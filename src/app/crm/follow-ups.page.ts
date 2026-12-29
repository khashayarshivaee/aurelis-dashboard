import { DatePipe, TitleCasePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { IonIcon } from '@ionic/angular';
import { chevronForwardOutline, timeOutline } from 'ionicons/icons';
import { Subscription } from 'rxjs';
import { CustomerList } from './customer-list';
import {
  FollowUpService,
  type FollowUp,
  type FollowUpEntry,
  type FollowUpFilters,
  type View,
  views,
} from './follow-up.service';
import { LeadAssignee } from './lead-assignee';
import { LeadDialog } from './lead-dialog';
import { leadError, type Page, type Person, stages } from './lead.service';

@Component({
  selector: 'app-follow-ups',
  imports: [DatePipe, TitleCasePipe, IonIcon, LeadDialog, LeadAssignee, CustomerList],
  templateUrl: 'follow-ups.page.html',
  styleUrl: 'follow-ups.page.scss',
})
export class FollowUpsPage {
  readonly editor = viewChild.required(LeadDialog);
  readonly views = views;
  readonly stages = stages;
  readonly icons = { chevronForwardOutline, timeOutline };
  readonly view = signal<View>('today');
  readonly counts = signal<Record<View, number> | null>(null);
  readonly result = signal<Page<FollowUp | FollowUpEntry> | null>(null);
  readonly customer = signal<Person | null>(null);
  readonly assignee = signal<Person | null>(null);
  readonly picking = signal(false);
  readonly leadId = signal('');
  readonly fault = signal('');
  readonly countError = signal('');
  private api = inject(FollowUpService);
  private filters: FollowUpFilters = {};
  private requests = new Subscription();
  private page = 1;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.requests.unsubscribe());
    this.api.changes.pipe(takeUntilDestroyed()).subscribe(() => this.refresh(this.page));
    this.refresh();
  }

  apply(): void {
    const id = this.leadId().trim();
    if (id && (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) {
      this.fault.set('Enter a valid lead ID.');
      return;
    }
    this.filters = {};
    const customer = this.customer();
    const assignee = this.assignee();
    if (customer) this.filters.crm_customer_id = customer.id;
    if (assignee) this.filters.assigned_to = assignee.id;
    if (id) this.filters.lead_id = Number(id);
    this.refresh();
  }

  reset(): void {
    this.leadId.set('');
    this.customer.set(null);
    this.assignee.set(null);
    this.apply();
  }

  refresh(page = 1): void {
    this.requests.unsubscribe();
    this.requests = new Subscription();
    this.page = page;
    this.fault.set('');
    this.countError.set('');
    this.result.set(null);
    this.counts.set(null);
    this.requests.add(
      this.api.counters(this.filters).subscribe({
        next: (counts) => this.counts.set(counts),
        error: (error) => this.countError.set(leadError(error)),
      }),
    );
    this.requests.add(
      this.api.directory(this.view(), this.filters, page).subscribe({
        next: (result) => {
          if (page > 1 && !result.data.length) this.refresh(page - 1);
          else this.result.set(result);
        },
        error: (error) => this.fault.set(leadError(error)),
      }),
    );
  }
}
