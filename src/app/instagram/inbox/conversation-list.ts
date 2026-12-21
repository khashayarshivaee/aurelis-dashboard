import { DatePipe } from '@angular/common';
import { Component, inject, output } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { searchOutline } from 'ionicons/icons';

import { AvatarComponent } from './avatar';
import { customerName } from './inbox.service';
import { InboxState } from './inbox.state';

@Component({
  selector: 'app-conversation-list',
  imports: [AvatarComponent, DatePipe, IonIcon],
  templateUrl: 'conversation-list.html',
  styleUrls: ['conversation-list.scss', 'inbox-filters.scss'],
})
export class ConversationListComponent {
  readonly state = inject(InboxState);
  readonly choose = output<number>();
  readonly filters = [
    { id: 'all', label: 'All', empty: 'No conversations yet. Sync to check Instagram.' },
    { id: 'unread', label: 'Unread', empty: 'No unread conversations.' },
    { id: 'new_requests', label: 'New Requests', empty: 'No new requests.' },
    { id: 'unanswered', label: 'Unanswered', empty: 'No unanswered conversations.' },
  ] as const;
  readonly name = customerName;
  readonly searchIcon = searchOutline;
  format(timestamp: string): string {
    const day = (date: number) => Math.floor((date + 14400000) / 86400000);
    const days = day(Date.now()) - day(Date.parse(timestamp));
    return days === 0 ? 'HH:mm' : days === 1 ? "'Yesterday'" : days < 7 ? 'EEE' : 'd MMM';
  }
}
