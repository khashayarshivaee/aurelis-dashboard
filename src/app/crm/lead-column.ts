import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { calendarOutline, personOutline } from 'ionicons/icons';
import type { Subscription } from 'rxjs';
import {
  aed,
  closed,
  type Filters,
  type Lead,
  leadError,
  LeadService,
  type Page,
  type Stage,
  stages,
} from './lead.service';

@Component({
  selector: 'app-lead-column',
  imports: [DatePipe, IonIcon],
  templateUrl: 'lead-column.html',
  styleUrl: 'lead-column.scss',
})
export class LeadColumn {
  readonly stage = input.required<Stage>();
  readonly filters = input.required<Filters>();
  readonly query = input.required<string>();
  readonly totals = input<{ count: number; estimated_value: string }>();
  readonly dragging = input<Lead | null>(null);
  readonly open = output<Lead>();
  readonly leadDragChanged = output<Lead | null>();
  readonly move = output<Stage>();
  readonly labels = stages;
  readonly icons = { calendarOutline, personOutline };
  readonly aed = aed;
  readonly page = signal<Page<Lead> | null>(null);
  readonly error = signal('');
  readonly loading = signal(false);
  readonly hover = signal(false);
  private api = inject(LeadService);
  private request?: Subscription;
  private index = 1;

  constructor() {
    effect((onCleanup) => {
      this.filters();
      this.query();
      this.stage();
      this.page.set(null);
      this.load(1);
      onCleanup(() => this.request?.unsubscribe());
    });
  }

  load(index: number): void {
    this.request?.unsubscribe();
    this.index = index;
    this.error.set('');
    this.loading.set(true);
    this.request = this.api.directory({ ...this.filters(), status: this.stage() }, index, this.query()).subscribe({
      next: (result) => {
        this.page.set(result);
        this.loading.set(false);
      },
      error: (error) => {
        this.loading.set(false);
        this.error.set(leadError(error));
      },
    });
  }

  retry(): void {
    this.load(this.index);
  }

  movable(lead: Lead): boolean {
    return !lead.archived_at && !closed(lead.status);
  }

  overdue(lead: Lead): boolean {
    return this.movable(lead) && !!lead.next_follow_up_at && Date.parse(lead.next_follow_up_at) < Date.now();
  }

  start(event: DragEvent, lead: Lead): void {
    if (!this.movable(lead)) return;
    event.dataTransfer?.setData('text/plain', 'lead');
    this.leadDragChanged.emit(lead);
  }

  over(event: DragEvent): void {
    if (this.dragging() && this.dragging()?.status !== this.stage()) {
      event.preventDefault();
      this.hover.set(true);
    }
  }

  drop(event: DragEvent): void {
    event.preventDefault();
    this.hover.set(false);
    if (this.dragging() && this.dragging()?.status !== this.stage()) this.move.emit(this.stage());
  }
}
