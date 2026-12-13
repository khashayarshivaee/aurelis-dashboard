import { Component, HostListener, viewChild, type ElementRef, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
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
  readonly heading = signal('Overview');
  readonly drawer = viewChild.required<ElementRef<HTMLDialogElement>>('drawer');
  onPageChange(outlet: RouterOutlet): void {
    this.heading.set(outlet.activatedRouteData['heading'] ?? 'Overview');
  }
  @HostListener('window:resize')
  closeOnDesktop(): void {
    if (window.innerWidth >= 1024) this.drawer().nativeElement.close();
  }
}
