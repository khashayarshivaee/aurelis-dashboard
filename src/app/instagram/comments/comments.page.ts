import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { arrowBackOutline, refreshOutline, syncOutline } from 'ionicons/icons';

import { CommentListComponent } from './comment-list';
import { CommentPostComponent } from './comment-post';
import { CommentThreadComponent } from './comment-thread';
import { CommentsState } from './comments.state';

@Component({
  selector: 'app-comments',
  imports: [RouterLink, IonIcon, CommentListComponent, CommentThreadComponent, CommentPostComponent],
  providers: [CommentsState],
  templateUrl: 'comments.page.html',
  styleUrl: 'comments.page.scss',
})
export class CommentsPage {
  readonly state = inject(CommentsState);
  readonly icons = { arrowBackOutline, refreshOutline, syncOutline };
  readonly statuses: Record<string, string> = {
    queued: 'Sync queued',
    running: 'Syncing…',
    partial: 'Partial sync · Sync again to continue',
    success: 'Synced',
    rate_limited: 'Instagram is limiting requests. Try again later.',
    access_denied: 'Check Instagram permissions',
    busy: 'Another sync is running',
    unavailable: 'Sync unavailable',
  };
  ionViewWillLeave(): void {
    this.state.pause();
  }
  ionViewWillEnter(): void {
    this.state.resume();
  }
}
