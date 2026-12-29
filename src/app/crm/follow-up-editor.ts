import { DatePipe, TitleCasePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  dubaiInput,
  dubaiToUtc,
  FollowUpService,
  type Action,
  type FollowUpEntry,
  type Schedule,
} from './follow-up.service';
import { leadError, type Detail, type Page } from './lead.service';

@Component({
  selector: 'app-follow-up-editor',
  imports: [DatePipe, TitleCasePipe, ReactiveFormsModule],
  templateUrl: 'follow-up-editor.html',
  styleUrl: 'follow-up-editor.scss',
})
export class FollowUpEditor {
  readonly lead = input.required<Detail>();
  readonly mode = input.required<Action | 'history'>();
  readonly committed = output<Schedule>();
  readonly stale = output<void>();
  readonly cancelled = output<void>();
  readonly history = signal<Page<FollowUpEntry> | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  private api = inject(FollowUpService);
  private destroy = inject(DestroyRef);
  private retry?: { payload: string; id: string };
  readonly form = inject(FormBuilder).nonNullable.group({
    next: [''],
    note: ['', Validators.maxLength(4000)],
    replacement: [false],
  });

  ngOnInit(): void {
    if (this.mode() === 'history') this.load(1);
    if (this.mode() === 'reschedule') this.form.controls.next.setValue(dubaiInput(this.lead().next_follow_up_at));
  }

  load(page: number): void {
    this.history.set(null);
    this.error.set('');
    this.api
      .history(this.lead().id, page)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => this.history.set(result),
        error: (error) => this.error.set(leadError(error)),
      });
  }

  save(): void {
    const action = this.mode();
    if (this.busy() || action === 'history') return;
    const lead = this.lead();
    const value = this.form.getRawValue();
    const needsDate = action !== 'complete' || value.replacement;
    const next = needsDate ? dubaiToUtc(value.next) : null;
    if (this.form.invalid || (needsDate && (!next || !/^\d{4}-/.test(next)))) {
      this.error.set('Enter a valid Dubai date and time and check the note length.');
      return;
    }
    const body = {
      expected_revision: lead.follow_up_revision,
      next_follow_up_at: next,
      note: value.note.trim() || null,
    };
    const payload = JSON.stringify([lead.id, action, body]);
    if (this.retry?.payload !== payload) this.retry = { payload, id: crypto.randomUUID() };
    this.busy.set(true);
    this.error.set('');
    this.api
      .change(lead.id, action, { ...body, client_id: this.retry.id })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.busy.set(false);
          this.committed.emit(result);
        },
        error: (error) => {
          this.busy.set(false);
          if (error instanceof HttpErrorResponse && error.status === 409) this.stale.emit();
          else this.error.set(leadError(error));
        },
      });
  }
}
