import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { sessionInterceptor } from '../../auth/session.interceptor';
import { catalogUrl } from '../diamond.service';
import { hundredths } from '../catalog-form/catalog-form.component';
import { DiamondCatalogPage } from './diamond-catalog.page';

const shapes = catalogUrl + 'diamond-shapes';
const weights = catalogUrl + 'diamond-weights';
const round = { id: 1, slug: 'round', name: 'Round', sort_order: 1, is_active: true, icon_key: null };
const pear = { ...round, id: 2, slug: 'pear', name: 'Pear' };
const small = { id: 1, carat: '0.10', carat_hundredths: 10, sort_order: 1, is_active: false };
const large = { ...small, id: 2, carat: '1.00', carat_hundredths: 100, is_active: true };

describe('Diamond catalog', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([sessionInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  async function setup() {
    const fixture = TestBed.createComponent(DiamondCatalogPage);
    http.expectOne(shapes).flush({ data: [round, pear] });
    http.expectOne(weights).flush({ data: [small, large] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectOne(shapes + '/1/weights').flush({ data: [{ ...small, combination_active: true }] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }
  it('parses decimal strings without floating point rounding', () => {
    expect(hundredths('0.29')).toBe(29);
    expect(hundredths('1.0')).toBe(100);
    for (const invalid of ['0', '-1', '1.001', '1e2', '21474836.48']) expect(hundredths(invalid)).toBeUndefined();
  });
  it('previews without writing and loads the selected shape independently', async () => {
    const fixture = await setup();
    const root: HTMLElement = fixture.nativeElement;
    const icon = root.querySelector<HTMLElement>('app-diamond-preview app-diamond-icon')!;
    expect(Number(icon.style.transform.slice(6, -1))).toBeCloseTo(Math.cbrt(0.1), 5);
    root.querySelectorAll<HTMLButtonElement>('app-weight-selector .carat')[1].click();
    fixture.detectChanges();
    expect(icon.style.transform).toBe('scale(1)');
    http.verify();
    root.querySelectorAll<HTMLButtonElement>('app-shape-selector button')[1].click();
    http.expectOne(shapes + '/2/weights').flush({ data: [{ ...large, combination_active: true }] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(icon.querySelector('svg')?.getAttribute('aria-label')).toBe('pear cut');
    expect(fixture.componentInstance.enabled()).toEqual(new Set([2]));
  });
  it('saves a single explicit replacement, preserving globally inactive links and reloading', async () => {
    const fixture = await setup();
    const page = fixture.componentInstance;
    page.toggle(2);
    const task = page.save();
    void page.save();
    const request = http.expectOne({ url: shapes + '/1/weights', method: 'PUT' });
    expect(request.request.body).toEqual({ weight_ids: [1, 2] });
    expect(request.request.withCredentials).toBe(true);
    request.flush({ data: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectOne(shapes).flush({ data: [round] });
    http.expectOne(weights).flush({ data: [small, large] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectOne(shapes + '/1/weights').flush({
      data: [
        { ...small, combination_active: true },
        { ...large, combination_active: true },
      ],
    });
    await task;
    expect(page.dirty()).toBe(false);
    expect(page.status()).toContain('saved');
  });
  it('retains the draft after access or validation errors', async () => {
    const page = (await setup()).componentInstance;
    page.toggle(1);
    for (const status of [403, 422, 401]) {
      const task = page.save();
      http
        .expectOne(shapes + '/1/weights')
        .flush({ errors: { weight_ids: ['Invalid weight.'] } }, { status, statusText: 'Error' });
      await task;
      expect(page.dirty()).toBe(true);
      expect(page.error()).toContain(
        status === 403 ? 'Access denied' : status === 422 ? 'Invalid weight' : 'session has ended',
      );
    }
  });

  it('creates records and blocks duplicate writes if the authoritative reload fails', async () => {
    const page = (await setup()).componentInstance;
    const input = { name: 'Heart', slug: 'heart', icon_key: null, is_active: true, sort_order: 3 };
    page.open({ kind: 'shape' });
    const task = page.save(input);
    const request = http.expectOne({ url: shapes, method: 'POST' });
    expect(request.request.body).toEqual(input);
    request.flush({ data: { ...input, id: 3 } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectOne(shapes).flush(null, { status: 503, statusText: 'Unavailable' });
    http.expectOne(weights).flush({ data: [small, large] });
    await task;
    expect(page.busy()).toBe(true);
    expect(page.status()).toContain('saved');
    const retry = page.retry();
    http.expectOne(shapes).flush({ data: [round, pear, { ...input, id: 3 }] });
    http.expectOne(weights).flush({ data: [small, large] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectOne(shapes + '/3/weights').flush({ data: [] });
    await retry;
    expect(page.shape()?.name).toBe('Heart');
    page.open({ kind: 'weight' });
    const weight = { carat_hundredths: 29, is_active: true, sort_order: 2 };
    const saving = page.save(weight);
    const create = http.expectOne({ url: weights, method: 'POST' });
    expect(create.request.body).toEqual(weight);
    const added = { ...weight, id: 3, carat: '0.29' };
    create.flush({ data: added });
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectOne(shapes).flush({ data: [round, pear, { ...input, id: 3 }] });
    http.expectOne(weights).flush({ data: [small, added, large] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectOne(shapes + '/3/weights').flush({ data: [] });
    await saving;
    expect(page.weight()?.carat).toBe('0.29');
  });
});
