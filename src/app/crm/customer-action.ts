import { Component, DestroyRef, inject, input, output, signal, viewChild, type ElementRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonIcon } from '@ionic/angular';
import { addOutline, closeOutline, createOutline, personAddOutline, peopleOutline } from 'ionicons/icons';
import type { Observable } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { CustomerList } from './customer-list';
import {
  CustomerService,
  problem,
  sources,
  type Acquisition,
  type Customer,
  type Profile,
  type SocialSource,
  type Summary,
} from './customer.service';

type Step = 'choice' | 'profile' | 'pick' | 'confirm' | 'done';
@Component({
  selector: 'app-customer-action',
  imports: [ReactiveFormsModule, CustomerList, IonIcon],
  templateUrl: 'customer-action.html',
  styleUrl: 'customer-action.scss',
})
export class CustomerAction {
  readonly source = input<SocialSource>();
  readonly customer = input<Customer>();
  readonly saved = output<Summary>();
  readonly auth = inject(AuthService);
  readonly icons = { addOutline, closeOutline, createOutline, personAddOutline, peopleOutline };
  readonly labels = sources;
  readonly manual: Acquisition[] = ['manual', 'whatsapp', 'telephone', 'in_store'];
  readonly step = signal<Step>('choice');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly selected = signal<Summary | null>(null);
  readonly message = signal('');
  private api = inject(CustomerService);
  private destroy = inject(DestroyRef);
  private modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  private retry?: { payload: string; id: string };
  private fb = inject(FormBuilder).nonNullable;
  readonly form = this.fb.group({
    display_name: ['', [Validators.required, Validators.pattern(/^(?=.*\S)[^\p{C}]+$/u), Validators.maxLength(150)]],
    phone: ['', Validators.pattern(/^\+[1-9]\d{7,14}$/)],
    email: ['', [Validators.email, Validators.maxLength(254)]],
    country: ['', Validators.pattern(/^[a-zA-Z]{2}$/)],
    preferred_language: ['', [Validators.pattern(/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/), Validators.maxLength(35)]],
    creation_source: this.fb.control<Acquisition>('manual'),
  });

  open(): void {
    const customer = this.customer();
    this.form.reset({
      display_name: customer?.display_name ?? '',
      phone: customer?.phone ?? '',
      email: customer?.email ?? '',
      country: customer?.country ?? '',
      preferred_language: customer?.preferred_language ?? '',
    });
    this.retry = undefined;
    this.selected.set(null);
    this.go(this.source() ? 'choice' : 'profile');
    this.modal().nativeElement.showModal();
  }

  go(step: Step): void {
    this.error.set('');
    this.step.set(step);
  }

  close(): void {
    if (!this.busy()) {
      this.modal().nativeElement.close();
      this.form.reset();
      this.retry = undefined;
      this.go('choice');
    }
  }

  choose(customer: Summary): void {
    this.selected.set(customer);
    this.go('confirm');
  }

  link(): void {
    const customer = this.selected();
    const source = this.source();
    if (customer && source && !customer.archived_at && !this.busy()) {
      this.submit(this.api.link(customer.id, source), 'Instagram source linked');
    }
  }

  save(): void {
    if (this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    const profile: Profile = {
      display_name: value.display_name.trim(),
      phone: value.phone || null,
      email: value.email || null,
      country: value.country.toUpperCase() || null,
      preferred_language: value.preferred_language || null,
    };
    const customer = this.customer();
    const source = this.source();
    if (customer) {
      this.submit(this.api.update(customer.id, profile), 'Customer updated');
    } else if (source) {
      this.submit(this.api.create({ ...profile, source }), 'Customer linked');
    } else {
      const body = { ...profile, creation_source: value.creation_source };
      const payload = JSON.stringify(body);
      if (this.retry?.payload !== payload) this.retry = { payload, id: crypto.randomUUID() };
      this.submit(this.api.create({ ...body, client_id: this.retry.id }), 'Customer created');
    }
  }

  private submit(request: Observable<Summary>, message: string): void {
    this.busy.set(true);
    this.error.set('');
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (customer) => {
        this.busy.set(false);
        if (this.source()) {
          this.selected.set(customer);
          this.message.set(customer.archived_at ? 'This source is already linked to an archived customer.' : message);
          this.go('done');
        } else {
          this.close();
          this.saved.emit(customer);
        }
      },
      error: (error) => {
        this.busy.set(false);
        this.error.set(problem(error, !!this.source()));
      },
    });
  }
}
