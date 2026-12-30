import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { remindersUrl } from '../crm/reminder.service';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { AuthService, type Account } from '../auth/auth.service';

import { ProfileComponent } from './profile.component';
import { ShellComponent } from './shell.component';

describe('Authenticated workspace', () => {
  const account: Account = { id: 1, name: 'Avery Lee', role: 'staff', email: 'avery@example.test' };
  const user = signal<Account>(account);
  const logout = vi.fn();
  beforeEach(() => {
    user.set(account);
    logout.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: { user, logout } },
      ],
    });
  });
  it('shows account identity and limits team navigation to administrators', () => {
    const fixture = TestBed.createComponent(ShellComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain(account.name);
    expect(root.textContent).toContain('staff');
    expect(root.textContent).not.toContain('Team & Access');
    expect(root.textContent).not.toContain('Customers');
    expect(root.textContent).not.toContain('Sales Pipeline');
    expect(root.querySelector('app-notification-center')).toBeNull();
    expect(root.textContent).not.toContain('Follow-ups');
    expect(root.querySelector('[aria-label="Jewellery"]')).toBeNull();
    user.set({ ...account, role: 'administrator' });
    fixture.detectChanges();
    expect(root.querySelector<HTMLButtonElement>('.desktop [aria-label^="Team"]')?.disabled).toBe(true);
    expect(root.querySelectorAll('.desktop nav a')).toHaveLength(6);
    expect(root.querySelector('.desktop [aria-label="Diamond Catalog"]')).toBeTruthy();
    expect(root.querySelector('.desktop [aria-label="Follow-ups"]')).toBeTruthy();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(remindersUrl + '/realtime').flush({ data: null });
    http.expectOne(remindersUrl + '/unread-count').flush({ data: { unread: 3 } });
    fixture.detectChanges();
    expect(root.querySelector('app-notification-center .bell')?.textContent).toContain('3');
    http.verify();
    expect(root.querySelector('.desktop [aria-label="Sales Pipeline"]')).toBeTruthy();
    expect(root.querySelector('.desktop [aria-label="Customers"]')).toBeTruthy();
    root.querySelector<HTMLButtonElement>('.desktop .collapse')?.click();
    fixture.detectChanges();
    expect(root.querySelector('.frame.compact')).toBeTruthy();
  });
  it('replaces the authenticated route after logout', async () => {
    const profile = TestBed.createComponent(ProfileComponent).componentInstance;
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await profile.logout();
    expect(logout).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });
  it('keeps the session accessible for retry when logout fails', async () => {
    const profile = TestBed.createComponent(ProfileComponent).componentInstance;
    logout.mockRejectedValueOnce(new Error());
    await profile.logout();
    expect(profile.error()).toBeTruthy();
    expect(profile.busy()).toBe(false);
  });
});
