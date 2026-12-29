import { Component, computed, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { addOutline, searchOutline, optionsOutline } from 'ionicons/icons';
import type { Subscription } from 'rxjs';
import { FollowUpService } from './follow-up.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CustomerList } from './customer-list';
import { sources } from './customer.service';
import { LeadAssignee } from './lead-assignee';
import { LeadColumn } from './lead-column';
import { LeadDialog } from './lead-dialog';
import {
  aed,
  type Filters,
  type Lead,
  leadError,
  LeadService,
  type Person,
  type Pipeline,
  priorities,
  type Source,
  type Stage,
  stageKeys,
  stages,
} from './lead.service';

@Component({
  selector: 'app-leads',
  imports: [LeadDialog, LeadColumn, LeadAssignee, CustomerList, IonIcon],
  templateUrl: 'leads.page.html',
  styleUrl: 'leads.page.scss',
})
export class LeadsPage {
  readonly editor = viewChild.required(LeadDialog);
  readonly icons = { addOutline, searchOutline, optionsOutline };
  readonly stages = stages;
  readonly stageKeys = stageKeys;
  readonly priorities = priorities;
  readonly sources = sources;
  readonly sourceKeys = Object.keys(sources) as Source[];
  readonly aed = aed;
  readonly filters = signal<Filters>({ archive: 'active' });
  readonly customer = signal<Person | null>(null);
  readonly assignee = signal<Person | null>(null);
  readonly query = signal('');
  readonly searchText = signal('');
  readonly expanded = signal(false);
  readonly picking = signal(false);
  readonly dragging = signal<Lead | null>(null);
  readonly pipeline = signal<Pipeline | null>(null);
  readonly fault = signal('');
  readonly notice = signal('');
  private api = inject(LeadService);
  private media = window.matchMedia('(max-width: 899px)');
  readonly compact = signal(this.media.matches);

  readonly columns = computed(() => {
    const status = this.filters().status;
    return status ? [status] : this.compact() ? ['new' as Stage] : stageKeys;
  });
  private request?: Subscription;
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    const resize = () => this.compact.set(this.media.matches);
    this.media.addEventListener?.('change', resize);
    inject(DestroyRef).onDestroy(() => {
      this.media.removeEventListener?.('change', resize);
      this.request?.unsubscribe();
      clearTimeout(this.timer);
    });
    inject(FollowUpService)
      .changes.pipe(takeUntilDestroyed())
      .subscribe(() => this.refresh(this.notice()));
    this.refresh();
  }

  search(value: string): void {
    this.searchText.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.query.set(value.trim());
      this.refresh();
    }, 300);
  }

  filter(changes: Partial<Filters>): void {
    const next = { ...this.filters(), ...changes };
    for (const key of Object.keys(next) as (keyof Filters)[]) {
      if (next[key] === undefined) delete next[key];
    }
    this.filters.set(next);
    this.refresh();
  }

  reset(): void {
    clearTimeout(this.timer);
    this.searchText.set('');
    this.query.set('');
    this.customer.set(null);
    this.assignee.set(null);
    this.filters.set({ archive: 'active' });
    this.refresh();
  }

  saved(lead: Lead): void {
    if (this.compact() && !lead.archived_at && this.filters().archive !== 'archived') {
      this.filters.update((filters) => ({ ...filters, status: lead.status }));
    }
    this.notice.set('Lead saved.');
  }

  refresh(message = ''): void {
    this.notice.set(message);
    this.fault.set('');
    this.pipeline.set(null);
    this.request?.unsubscribe();
    this.filters.update((filters) => ({ ...filters }));
    if (this.query()) return;
    this.request = this.api.pipeline(this.filters()).subscribe({
      next: (result) => this.pipeline.set(result),
      error: (error) => this.fault.set(leadError(error)),
    });
  }

  drop(stage: Stage): void {
    const lead = this.dragging();
    this.dragging.set(null);
    if (lead && Number.isSafeInteger(lead.id) && lead.id > 0) this.editor().open(lead, stage);
  }
}
