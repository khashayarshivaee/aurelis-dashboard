import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { CustomerAction } from './customer-action';
import { customersUrl } from './customer.service';

describe('Customer management', () => {
  let action: CustomerAction;
  let http: HttpTestingController;
  const source = { source_type: 'instagram_contact', source_id: 17 } as const;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { user: () => ({ role: 'administrator' }) } },
      ],
    });
    const fixture = TestBed.createComponent(CustomerAction);
    fixture.detectChanges();
    action = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('validates fields and reuses a UUID only for unchanged attempts', () => {
    action.form.patchValue({ display_name: '  ', phone: '123', email: 'bad', country: 'USA', preferred_language: '!' });
    action.save();
    http.expectNone(customersUrl);
    action.form.reset({ display_name: 'Sample', creation_source: 'whatsapp' });
    const attempt = () => {
      action.save();
      const request = http.expectOne(customersUrl);
      expect(request.request.body.creation_source).toBe('whatsapp');
      request.flush({}, { status: 503, statusText: 'Unavailable' });
      return request.request.body.client_id;
    };
    const original = attempt();
    expect(original).toMatch(/^[a-f0-9-]{36}$/);
    expect(attempt()).toBe(original);
    action.form.patchValue({ country: 'ae' });
    expect(attempt()).not.toBe(original);
  });
  it('sends only the local source and handles an existing archived link', () => {
    const fixture = TestBed.createComponent(CustomerAction);
    fixture.componentRef.setInput('source', source);
    fixture.detectChanges();
    const editor = fixture.componentInstance;
    editor.form.patchValue({ display_name: 'Sample' });
    editor.save();
    const request = http.expectOne(customersUrl);
    expect(request.request.body.source).toEqual(source);
    expect(request.request.body.client_id).toBeUndefined();
    request.flush({ data: { id: 4, display_name: 'Original', archived_at: '2026-01-01' } });
    expect(editor.message()).toContain('archived');
    expect(editor.selected()?.display_name).toBe('Original');
  });
  it('handles conflicts and unavailable links without exposing server messages', () => {
    const fixture = TestBed.createComponent(CustomerAction);
    fixture.componentRef.setInput('source', source);
    fixture.detectChanges();
    const editor = fixture.componentInstance;
    editor.choose({ id: 9, display_name: 'A', creation_source: 'manual', created_at: '2026-01-01', archived_at: null });
    for (const status of [409, 404]) {
      editor.link();
      http.expectOne(customersUrl + '/9/sources').flush({ message: 'private' }, { status, statusText: 'Error' });
      expect(editor.error()).toContain(status === 409 ? 'already be linked' : 'unavailable');
      expect(editor.error()).not.toContain('private');
    }
  });
});
