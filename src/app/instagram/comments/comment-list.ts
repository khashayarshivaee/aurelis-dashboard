import { Component, inject } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { searchOutline, chatbubbleOutline, imageOutline } from 'ionicons/icons';

import { InstagramAssetPipe } from '../instagram-asset.pipe';

import { filters } from './comments.service';
import { CommentsState } from './comments.state';

@Component({
  selector: 'app-comment-list',
  imports: [InstagramAssetPipe, IonIcon],
  templateUrl: 'comment-list.html',
  styleUrls: ['comment-list.scss', 'comment-filters.scss'],
})
export class CommentListComponent {
  readonly state = inject(CommentsState);
  readonly filters = filters;
  readonly icons = { searchOutline, chatbubbleOutline, imageOutline };
  relative(date: string | null): string {
    if (!date) return '';
    const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 60000));
    return minutes < 1
      ? 'Now'
      : minutes < 60
        ? minutes + 'm'
        : minutes < 1440
          ? Math.floor(minutes / 60) + 'h'
          : Math.floor(minutes / 1440) + 'd';
  }
}
