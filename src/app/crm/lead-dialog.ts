import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, output, signal, viewChild, type ElementRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonIcon } from '@ionic/angular';
import { closeOutline } from 'ionicons/icons';
import type { Observable, Subscription } from 'rxjs';
import { FollowUpEditor } from './follow-up-editor';
import { FollowUpService, type Action, type Schedule, dubaiInput, dubaiToUtc } from './follow-up.service';
import { CustomerList } from './customer-list';
import { sources } from './customer.service';
import { LeadAssignee } from './lead-assignee';
import {
  aed,
  closed,
  type Detail,
  type History,
  type Lead,
  leadError,
  type LeadFields,
  LeadService,
  type Page,
  type Person,
  priorities,
  type Priority,
  type Source,
  type Stage,
  stageKeys,
  stages,
} from './lead.service';

type Panel = 'create' | 'customer' | 'detail' | 'edit' | 'move' | 'archive' | 'history' | 'followUp';
const titles: Record<Panel, string> = {
  create: 'Create Lead',
  customer: 'Select customer',
  detail: 'Lead details',
  edit: 'Edit lead',
  move: 'Change stage',
  archive: 'Archive lead',
  history: 'Stage history',
  followUp: 'Follow-up',
};

@Component({
  selector: 'app-lead-dialog',
  imports: [FollowUpEditor, DatePipe, IonIcon, ReactiveFormsModule, CustomerList, LeadAssignee],
  templateUrl: 'lead-dialog.html',
  styleUrl: 'lead-dialog.scss',
})
export class LeadDialog {
  readonly saved = output<Lead>();
  readonly followUpMode = signal<Action | 'history'>('schedule');
  readonly followUpEditor = viewChild(FollowUpEditor);
  readonly notice = signal('');
  private followUps = inject(FollowUpService);
  readonly conflict = output<void>();
  readonly panel = signal<Panel>('detail');
  readonly detail = signal<Detail | null>(null);
  readonly customer = signal<Person | null>(null);
  readonly assignee = signal<Person | null>(null);
  readonly target = signal<Stage>('new');
  readonly reason = signal('');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly history = signal<Page<History> | null>(null);
  readonly titles = titles;
  readonly stages = stages;
  readonly stageKeys = stageKeys;
  readonly priorities = priorities;
  readonly sources = sources;
  readonly sourceKeys = Object.keys(sources) as Source[];
  readonly closed = closed;
  readonly aed = aed;
  readonly closeIcon = closeOutline;
  private api = inject(LeadService);
  private destroy = inject(DestroyRef);
  private modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  private request?: Subscription;
  private retry?: { payload: string; id: string };
  private fb = inject(FormBuilder).nonNullable;
  readonly form = this.fb.group({
    title: ['', [Validators.required, Validators.pattern(/^(?=.*\S)[^\p{C}]+$/u), Validators.maxLength(150)]],
    estimated_value: ['', Validators.pattern(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/)],
    lead_source: this.fb.control<Source>('manual'),
    priority: this.fb.control<Priority>('normal'),
    expected_closing_date: [''],
    next_follow_up_at: [''],
    product_interest: ['', Validators.maxLength(2000)],
    internal_notes: ['', Validators.maxLength(4000)],
  });

  create(customer: Person | null = null): void {
    this.reset();
    this.customer.set(customer ? { id: customer.id, display_name: customer.display_name } : null);
    this.go('create');
    this.modal().nativeElement.showModal();
  }

  open(lead: Lead, target?: Stage): void {
    this.openId(lead.id, target);
  }

  openId(id: number, target?: Stage): void {
    this.reset();
    this.go('detail');
    this.modal().nativeElement.showModal();
    this.load(id, target);
  }

  private load(id: number, target?: Stage): void {
    this.detail.set(null);
    this.request = this.api.detail(id).subscribe({
      next: (lead) => {
        this.detail.set(lead);
        if (target && !lead.archived_at && !closed(lead.status) && target !== lead.status) this.changeStage(target);
      },
      error: (error) => this.error.set(leadError(error)),
    });
  }

  private reset(): void {
    this.request?.unsubscribe();
    this.detail.set(null);
    this.customer.set(null);
    this.assignee.set(null);
    this.history.set(null);
    this.form.reset();
    this.retry = undefined;
    this.error.set('');
    this.reason.set('');
    this.notice.set('');
  }

  close(): void {
    if (this.busy() || this.followUpEditor()?.busy()) return;
    this.modal().nativeElement.close();
    this.reset();
  }

  go(panel: Panel): void {
    this.error.set('');
    this.notice.set('');
    this.panel.set(panel);
  }

  edit(lead: Detail): void {
    if (lead.archived_at || closed(lead.status)) return;
    this.customer.set({ id: lead.customer.id, display_name: lead.customer.display_name });
    this.assignee.set(lead.assignee);
    this.form.reset({
      title: lead.title,
      priority: lead.priority,
      lead_source: lead.lead_source,
      estimated_value: lead.estimated_value ?? '',
      expected_closing_date: lead.expected_closing_date ?? '',
      next_follow_up_at: dubaiInput(lead.next_follow_up_at),
      product_interest: lead.product_interest ?? '',
      internal_notes: lead.internal_notes ?? '',
    });
    this.go('edit');
  }

  save(): void {
    if (this.busy()) return;
    this.form.markAllAsTouched();
    const customer = this.customer();
    const assignee = this.assignee();
    if (!customer || !assignee || this.form.invalid) {
      this.error.set('Select a customer and administrator, and check the title and AED estimate.');
      return;
    }
    const value = this.form.getRawValue();
    const followUp = dubaiToUtc(value.next_follow_up_at);
    if (value.next_follow_up_at && !followUp) {
      this.error.set('Enter a valid follow-up date and time.');
      return;
    }
    const fields: LeadFields = {
      ...value,
      title: value.title.trim(),
      assigned_to: assignee.id,
      estimated_value: value.estimated_value || null,
      expected_closing_date: value.expected_closing_date || null,
      next_follow_up_at: followUp,
      product_interest: value.product_interest.trim() || null,
      internal_notes: value.internal_notes.trim() || null,
    };
    const lead = this.detail();
    if (lead) {
      this.submit(this.api.update(lead.id, fields));
      return;
    }
    const body = { ...fields, crm_customer_id: customer.id };
    const payload = JSON.stringify(body);
    if (this.retry?.payload !== payload) this.retry = { payload, id: crypto.randomUUID() };
    this.submit(this.api.create({ ...body, client_id: this.retry.id }));
  }

  followUp(mode: Action | 'history'): void {
    this.followUpMode.set(mode);
    this.go('followUp');
  }

  followUpSaved(schedule: Schedule): void {
    this.detail.update((lead) => (lead ? { ...lead, ...schedule } : null));
    this.go('detail');
    this.notice.set('Follow-up saved.');
    this.followUps.changes.next();
  }

  followUpConflict(id: number): void {
    this.go('detail');
    this.error.set('Conflict. The follow-up has changed. Check the latest schedule.');
    this.load(id);
    this.followUps.changes.next();
  }

  changeStage(target: Stage): void {
    this.target.set(target);
    this.reason.set('');
    this.go('move');
  }

  move(lead: Lead): void {
    if (
      this.busy() ||
      lead.archived_at ||
      this.target() === lead.status ||
      (closed(lead.status) && closed(this.target()))
    )
      return;
    if (this.target() === 'lost' && !this.reason().trim()) {
      this.error.set('Enter a reason for losing this lead.');
      return;
    }
    this.submit(this.api.move(lead, this.target(), this.reason()));
  }

  archive(lead: Lead): void {
    if (!this.busy()) this.submit(this.api.archive(lead));
  }

  loadHistory(id: number, page = 1): void {
    this.go('history');
    this.history.set(null);
    this.request?.unsubscribe();
    this.request = this.api.history(id, page).subscribe({
      next: (result) => this.history.set(result),
      error: (error) => this.error.set(leadError(error)),
    });
  }

  private submit(request: Observable<Lead>): void {
    this.error.set('');
    this.busy.set(true);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (lead) => {
        this.busy.set(false);
        this.close();
        this.saved.emit(lead);
        this.followUps.changes.next();
      },
      error: (error) => {
        this.busy.set(false);
        if (error instanceof HttpErrorResponse && error.status === 409) {
          this.conflict.emit();
          this.followUps.changes.next();
          const lead = this.detail();
          if (lead) {
            this.go('detail');
            this.load(lead.id);
          } else {
            this.customer.set(null);
            this.go('customer');
          }
        }
        this.error.set(leadError(error));
      },
    });
  }
}
