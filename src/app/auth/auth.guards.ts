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
