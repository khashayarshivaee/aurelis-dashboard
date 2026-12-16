import { Component, computed, effect, input, signal } from '@angular/core';

import { customerName, threadUrl, type Contact } from './inbox.service';

@Component({
  selector: 'app-inbox-avatar',
  template:
    '@if(contact().avatar_available && failed()!==url()){<img crossorigin="use-credentials" [src]="url()" alt="" (error)="failed.set(url())" loading="lazy" />}@else{<span aria-hidden="true">{{initials()}}</span>}',
  styles: [
    ':host{display:grid;place-items:center;flex:none;width:var(--avatar,52px);height:var(--avatar,52px);background:var(--avatar-surface,var(--champagne));color:var(--gold);border-radius:50%;overflow:hidden;font:500 calc(var(--avatar,52px)*.37) var(--display)}img{width:100%;height:100%;object-fit:cover}',
  ],
})
export class AvatarComponent {
  readonly contact = input.required<Contact>();
  readonly thread = input.required<number>();
  readonly failed = signal('');
  constructor() {
    effect(() => {
      this.contact();
      this.failed.set('');
    });
  }
  readonly url = computed(() => threadUrl(this.thread()) + '/avatar');
  readonly initials = computed(() =>
    customerName(this.contact())
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => Array.from(s)[0])
      .join('')
      .toUpperCase(),
  );
}
