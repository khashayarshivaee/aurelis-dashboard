import { Component, inject, signal, HostListener } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { arrowBackOutline, chatbubblesOutline, syncOutline } from 'ionicons/icons';

import { ConversationListComponent } from './conversation-list';
import { CustomerDetailsComponent } from './customer-details';
import { InboxState } from './inbox.state';
import { MessageThreadComponent } from './message-thread';

@Component({
  selector: 'app-inbox',
  imports: [IonIcon, RouterLink, ConversationListComponent, CustomerDetailsComponent, MessageThreadComponent],
  providers: [InboxState],
  templateUrl: 'inbox.page.html',
  styleUrls: ['inbox.page.scss', 'inbox-title.scss'],
})
export class InboxPage {
  readonly state = inject(InboxState);
  readonly icons = { arrowBackOutline, chatbubblesOutline, syncOutline };
  readonly wide = signal(window.innerWidth >= 1340);
  readonly profile = signal(false);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const value = Number(params.get('thread'));
      const id = Number.isSafeInteger(value) && value > 0 ? value : null;
      this.profile.set(params.has('details') ? params.get('details') === '1' : this.wide());
      if (id !== this.state.active()) void this.state.select(id);
    });
  }
  ionViewWillLeave(): void {
    this.state.pause();
  }
  ionViewWillEnter(): void {
    this.state.resume();
  }
  @HostListener('window:resize')
  resize(): void {
    const wide = window.innerWidth >= 1340;
    if (wide !== this.wide()) {
      this.wide.set(wide);
      this.profile.set(wide);
    }
  }
  open(id: number | null, details?: boolean): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { thread: id, details: details === undefined ? null : Number(details) },
      replaceUrl: !id || this.wide() || details === false,
    });
  }
}
