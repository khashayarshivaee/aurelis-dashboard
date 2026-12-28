import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { chevronBackOutline, chevronForwardOutline, searchOutline } from 'ionicons/icons';
import type { Subscription } from 'rxjs';
import { CustomerService, type Directory, problem, sources, type Summary } from './customer.service';

@Component({
  selector: 'app-customer-list',
  imports: [DatePipe, IonIcon],
  templateUrl: 'customer-list.html',
  styleUrl: 'customer-list.scss',
})
export class CustomerList {
  readonly selected = input<number | null>(null);
  readonly picker = input(false);
  readonly choose = output<Summary>();
  readonly loaded = output<Summary[]>();
  readonly icons = { searchOutline, chevronBackOutline, chevronForwardOutline };
  readonly labels = sources;
  readonly result = signal<Directory | null>(null);
  readonly status = signal<'active' | 'archived'>('active');
  readonly fault = signal('');
  readonly query = signal('');
  private api = inject(CustomerService);
  private request?: Subscription;
  private timer?: ReturnType<typeof setTimeout>;
  private page = 1;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel());
    this.load();
  }

  private cancel(): void {
    clearTimeout(this.timer);
    this.request?.unsubscribe();
    this.result.set(null);
    this.fault.set('');
  }

  search(value: string): void {
    this.cancel();
    this.query.set(value);
    this.timer = setTimeout(() => this.load(1), 300);
  }

  reset(status: 'active' | 'archived'): void {
    this.query.set('');
    this.status.set(status);
    this.load(1);
  }

  load(page = this.page): void {
    this.cancel();
    this.page = page;
    this.request = this.api.directory(this.status(), page, this.query()).subscribe({
      next: (result) => {
        this.result.set(result);
        this.loaded.emit(result.data);
      },
      error: (error) => this.fault.set(problem(error)),
    });
  }

  initials(name: string): string {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0])
      .join('')
      .toUpperCase();
  }
}
