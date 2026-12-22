import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthApi } from '../../core/api/auth.api';
import { Cafe } from '../../core/api/cafes.api';
import { platformGuard } from '../../core/auth.guard';
import { CafesPage } from './cafes.page';

describe('Café administration', () => {
  let http: HttpTestingController;
  const provider = { role_type: 'Admin', is_super_admin: true, shop_id: null, id: 1 };
  const cafe: Cafe = {
    id: 2, name: 'River Coffee', plan: 'Monthly', expires_on: null, days_left: null,
    is_active: true, expired: false, admin_id: 3, admin_name: 'Maya', admin_email: 'maya@example.test',
    shops: [{ id: 8, name: 'East End', code: 'E' }], user_count: 1, bill_count: 10, sales: 1250, last_sale_at: null
  };
  const list = () => http.expectOne(req => req.method === 'GET' && req.url.endsWith('/platform/cafes'));

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CafesPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('opens the provider panel only to a protected Admin', () => {
    const user = spyOn(TestBed.inject(AuthApi), 'getUser').and.returnValue(provider);
    expect(TestBed.runInInjectionContext(platformGuard)).toBeTrue();
    user.and.returnValue({ ...provider, is_super_admin: false });
    const url = TestBed.runInInjectionContext(platformGuard) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(url)).toBe('/billing');
  });

  it('filters by outlet, active subscriptions, expiry and suspension', () => {
    const fixture = TestBed.createComponent(CafesPage);
    fixture.detectChanges();
    list().flush({ data: [cafe, { ...cafe, id: 3, days_left: 0 },
      { ...cafe, id: 4, expired: true, days_left: -2 },
      { ...cafe, id: 5, is_active: false, expired: true }] });
    const panel = fixture.componentInstance;
    expect(panel.count('Active')).toBe(2);
    expect(panel.count('Due in 7 days')).toBe(1);
    expect(panel.count('Expired')).toBe(1);
    expect(panel.count('Suspended')).toBe(1);
    panel.filter = 'Expired';
    panel.query = 'east';
    expect(panel.visible.map(c => c.id)).toEqual([4]);
    panel.query = 'unknown';
    expect(panel.visible.length).toBe(0);
  });

  it('suspends only the selected café, refreshes access, and keeps the editor open on failure', () => {
    const fixture = TestBed.createComponent(CafesPage);
    fixture.detectChanges();
    list().flush({ data: [cafe] });
    const panel = fixture.componentInstance;
    panel.show('access', cafe);
    panel.save();
    const request = () => http.expectOne(req => req.method === 'PATCH' && req.url.endsWith('/platform/cafes/2'));
    const failed = request();
    expect(failed.request.body).toEqual({ is_active: false });
    failed.flush({message: 'Try again'}, {status: 409, statusText: 'Conflict'});
    expect(panel.formError).toBe('Try again');
    expect(panel.editor.nativeElement.open).toBeTrue();
    panel.save();
    request().flush({ data: { is_active: false } });
    list().flush({ data: [{ ...cafe, is_active: false }] });
    expect(panel.editor.nativeElement.open).toBeFalse();
    expect(panel.count('Suspended')).toBe(1);
  });
});
