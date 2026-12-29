import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LeadService, leadError, type Page, type Person } from './lead.service';

@Component({
  selector: 'app-lead-assignee',
  template: `
    <select
      aria-label="Assigned administrator"
      [disabled]="loading() || disabled()"
      (change)="choose($any($event.target).value)"
    >
      <option value="" [selected]="!selected()">{{ filter() ? 'All administrators' : 'Select administrator' }}</option>
      @if (selected(); as current) {
        @if (!contains(current.id)) {
          <option [value]="current.id" selected>{{ current.display_name }}</option>
        }
      }
      @for (person of result()?.data; track person.id) {
        <option [value]="person.id" [selected]="selected()?.id === person.id">{{ person.display_name }}</option>
      }
    </select>
    @if (error()) {
      <button type="button" (click)="load(1)">Retry administrators</button>
    }
    @if (result(); as page) {
      @if (page.meta.total > page.meta.per_page) {
        <div>
          <button type="button" [disabled]="loading() || page.meta.page === 1" (click)="load(page.meta.page - 1)">
            Previous
          </button>
          <span>{{ page.meta.page }}</span>
          <button
            type="button"
            [disabled]="loading() || page.meta.page * page.meta.per_page >= page.meta.total || page.meta.page >= 10000"
            (click)="load(page.meta.page + 1)"
          >
            Next
          </button>
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    select {
      width: 100%;
      height: 44px;
      background: var(--paper);
      color: inherit;
      border: 1px solid var(--rule);
      border-radius: 8px;
      padding: 0 10px;
      font-size: 0.86rem;
    }
    div {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 0.8rem;
    }
    button {
      color: var(--gold);
      min-height: 36px;
    }
    button:disabled {
      opacity: 0.45;
    }
  `,
})
export class LeadAssignee {
  readonly selected = input<Person | null>(null);
  readonly filter = input(false);
  readonly disabled = input(false);
  readonly changed = output<Person | null>();
  readonly result = signal<Page<Person> | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  private api = inject(LeadService);
  private destroy = inject(DestroyRef);

  constructor() {
    this.load(1);
  }

  load(page: number): void {
    this.loading.set(true);
    this.error.set('');
    this.api
      .assignees(page)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.result.set(result);
          this.loading.set(false);
        },
        error: (error) => {
          this.error.set(leadError(error));
          this.loading.set(false);
        },
      });
  }

  contains(id: number): boolean {
    return !!this.result()?.data.some((person) => person.id === id);
  }

  choose(id: string): void {
    this.changed.emit(this.result()?.data.find((person) => person.id === Number(id)) ?? null);
  }
}
