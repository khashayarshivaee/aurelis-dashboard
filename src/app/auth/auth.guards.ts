import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';

import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = async () => {
  const router = inject(Router);
  return (await inject(AuthService).restore()) || router.parseUrl('/login');
};
export const guestGuard: CanActivateFn = async () => {
  const router = inject(Router);
  return !(await inject(AuthService).restore()) || router.parseUrl('/home');
};

export const crmGuard: CanActivateFn = () =>
  inject(AuthService).user()?.role === 'administrator' || inject(Router).parseUrl('/home');

export const inboxGuard: CanActivateFn = () =>
  inject(AuthService).user()?.role === 'administrator' || inject(Router).parseUrl('/home/instagram');
