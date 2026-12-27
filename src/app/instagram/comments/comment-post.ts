import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { closeOutline, imageOutline, openOutline } from 'ionicons/icons';

import { InstagramAssetPipe } from '../instagram-asset.pipe';

import { CommentsState } from './comments.state';

@Component({
  selector: 'app-comment-post',
  imports: [DatePipe, IonIcon, InstagramAssetPipe],
  templateUrl: 'comment-post.html',
  styleUrl: 'comment-post.scss',
})
export class CommentPostComponent {
  readonly state = inject(CommentsState);
  readonly icons = { closeOutline, imageOutline, openOutline };
}
