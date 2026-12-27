import type { Routes } from '@angular/router';

import { authGuard, guestGuard, inboxGuard } from './auth/auth.guards';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'home',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell.component').then((m) => m.ShellComponent),
    canActivateChild: [authGuard],
    children: [
      {
        path: 'instagram/comments',
        title: 'Instagram Comments · AURELIS',
        data: { heading: 'Instagram' },
        loadComponent: () => import('./instagram/comments/comments.page').then((m) => m.CommentsPage),
      },
      {
        path: 'instagram/inbox',
        title: 'Instagram Inbox · AURELIS',
        data: { heading: 'Instagram' },
        canActivate: [inboxGuard],
        loadComponent: () => import('./instagram/inbox/inbox.page').then((m) => m.InboxPage),
      },
      {
        path: 'instagram',
        title: 'Instagram Manager · AURELIS',
        data: { heading: 'Instagram' },
        loadComponent: () => import('./instagram/instagram.page').then((m) => m.InstagramPage),
      },
      {
        path: '',
        title: 'Overview · AURELIS',
        data: { heading: 'Overview' },
        loadComponent: () => import('./home/home.page').then((m) => m.HomePage),
      },
    ],
  },
  {
    path: '',
    redirectTo: 'home',
    pathMatch: 'full',
  },
  { path: '**', redirectTo: 'home' },
];
