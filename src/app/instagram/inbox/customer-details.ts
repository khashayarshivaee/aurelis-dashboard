import { Component, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { closeOutline } from 'ionicons/icons';

import { CustomerAction } from '../../crm/customer-action';
import { AttachmentComponent } from './attachment';
import { AvatarComponent } from './avatar';
import {
  InboxService,
  customerName,
  mergeRows,
  type Conversation,
  type Contact,
  type Attachment,
} from './inbox.service';
import { InboxState } from './inbox.state';

@Component({
  selector: 'app-customer-details',
  imports: [CustomerAction, AvatarComponent, AttachmentComponent, IonIcon],
  templateUrl: 'customer-details.html',
  styleUrl: 'customer-details.scss',
})
export class CustomerDetailsComponent {
  readonly row = input.required<Conversation>();
  readonly dismiss = output<void>();
  readonly name = customerName;
  readonly closeIcon = closeOutline;
  readonly customer = signal<Contact | null>(null);
  readonly assets = signal<Attachment[]>([]);
  readonly busy = signal(false);
  readonly error = signal(false);
  readonly more = signal(false);
  readonly profileError = signal(false);
  private api = inject(InboxService);
  private destroy = inject(DestroyRef);
  private version = 0;
  private page = 0;
  readonly state = inject(InboxState);
  constructor() {
    effect(() => {
      this.state.revision();
      untracked(() => void this.load(1));
    });
  }
  async load(page = this.page + 1): Promise<void> {
    const id = this.row().id;
    const current = ++this.version;
    const valid = () => !this.destroy.destroyed && this.version === current;
    this.error.set(false);
    this.busy.set(true);
    if (page === 1) {
      this.profileError.set(false);
      void this.api
        .contact(id)
        .then((c) => {
          if (valid()) this.customer.set(c);
        })
        .catch(() => {
          if (valid()) this.profileError.set(true);
        });
    }
    try {
      const result = await this.api.media(id, page);
      if (!valid()) return;
      this.page = page;
      this.more.set(result.meta.has_more);
      this.assets.set(page === 1 ? result.data : mergeRows(this.assets(), result.data));
    } catch {
      if (valid()) this.error.set(true);
    } finally {
      if (valid()) this.busy.set(false);
    }
  }
}
