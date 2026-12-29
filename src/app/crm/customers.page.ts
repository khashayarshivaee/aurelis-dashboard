import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { arrowBackOutline, peopleOutline, logoInstagram } from 'ionicons/icons';
import type { Subscription } from 'rxjs';
import { CustomerAction } from './customer-action';
import { LeadDialog } from './lead-dialog';
import { CustomerList } from './customer-list';
import { CustomerService, problem, sources, type Customer, type Summary } from './customer.service';

@Component({
  selector: 'app-customers',
  imports: [LeadDialog, CustomerAction, CustomerList, DatePipe, IonIcon],
  templateUrl: 'customers.page.html',
  styleUrl: 'customers.page.scss',
})
export class CustomersPage {
  readonly lead = viewChild.required(LeadDialog);
  readonly leadNotice = signal('');
  readonly labels = sources;
  readonly icons = { arrowBackOutline, peopleOutline, logoInstagram };
  readonly selected = signal<number | null>(null);
  readonly customer = signal<Customer | null>(null);
  readonly fault = signal('');
  readonly saving = signal(false);
  readonly archiveError = signal('');
  private api = inject(CustomerService);
  private list = viewChild.required(CustomerList);
  private detail?: Subscription;
  private mutation?: Subscription;
  private desktop = window.matchMedia('(min-width: 1100px)');

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.detail?.unsubscribe();
      this.mutation?.unsubscribe();
    });
  }

  loaded(rows: Summary[]): void {
    if (!rows.some((row) => row.id === this.selected())) {
      this.select(this.desktop.matches ? (rows[0]?.id ?? null) : null);
    }
  }

  select(id: number | null): void {
    this.detail?.unsubscribe();
    this.leadNotice.set('');
    this.selected.set(id);
    this.customer.set(null);
    this.fault.set('');
    if (id) {
      this.detail = this.api.detail(id).subscribe({
        next: (customer) => this.customer.set(customer),
        error: (error) => this.fault.set(problem(error)),
      });
    }
  }

  saved(customer: Summary): void {
    this.select(customer.id);
    this.list().reset(customer.archived_at ? 'archived' : 'active');
  }

  changeArchive(dialog: HTMLDialogElement, customer: Customer): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.archiveError.set('');
    this.mutation = this.api.archive(customer.id, !customer.archived_at).subscribe({
      next: () => {
        this.saving.set(false);
        dialog.close();
        this.select(null);
        this.list().load(1);
      },
      error: (error) => {
        this.saving.set(false);
        this.archiveError.set(problem(error));
      },
    });
  }
}
