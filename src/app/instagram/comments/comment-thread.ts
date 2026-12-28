import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { chevronBackOutline, informationCircleOutline, chatbubblesOutline, sendOutline } from 'ionicons/icons';

import { CustomerAction } from '../../crm/customer-action';
import type { Thread, Entry } from './comments.service';
import { CommentsState } from './comments.state';

@Component({
  selector: 'app-comment-thread',
  imports: [DatePipe, IonIcon, CustomerAction],
  templateUrl: 'comment-thread.html',
  styleUrls: ['comment-thread.scss', 'comment-compose.scss'],
})
export class CommentThreadComponent {
  entries(thread: Thread): Entry[] {
    return [thread.data, ...thread.replies];
  }
  readonly state = inject(CommentsState);
  readonly icons = { chevronBackOutline, informationCircleOutline, chatbubblesOutline, sendOutline };
}
