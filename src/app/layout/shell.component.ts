import { Component, HostListener, viewChild, type ElementRef, signal, inject } from '@angular/core';
import { ActivatedRoute, RouterOutlet } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { menuOutline } from 'ionicons/icons';

import { ProfileComponent } from './profile.component';
import { SidebarComponent } from './sidebar.component';

@Component({
  selector: 'app-shell',
  imports: [IonContent, IonIcon, RouterOutlet, SidebarComponent, ProfileComponent],
  templateUrl: 'shell.component.html',
  styleUrl: 'shell.component.scss',
})
export class ShellComponent {
  readonly compact = signal(false);
  readonly menu = menuOutline;
  private route = inject(ActivatedRoute);
  readonly heading = signal('Overview');
  readonly drawer = viewChild.required<ElementRef<HTMLDialogElement>>('drawer');
  onPageChange(): void {
    this.heading.set(this.route.firstChild?.snapshot.data['heading'] ?? 'Overview');
  }
  @HostListener('window:resize')
  closeOnDesktop(): void {
    if (window.innerWidth >= 1024) this.drawer().nativeElement.close();
  }
}
