import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthApi } from '../../core/api/auth.api';
import { Cafe } from '../../core/api/cafes.api';
import { platformGuard } from '../../core/auth.guard';
import { BillingStore } from '../../core/state/billing.store';
import { DraftGuard } from '../billing/draft.guard';
import { CafesPage } from './cafes.page';

describe('Café administration', () => {
  let http: HttpTestingController;
  const provider = { role_type: 'Admin', is_super_admin: true, shop_id: null, id: 1 };
  const cafe: Cafe = {
    id: 2, name: 'River Coffee', plan: 'Monthly', expires_on: null, days_left: null,
    is_active: true, expired: false, admin_id: 3, admin_name: 'Maya', admin_email: 'maya@example.test',
    shops: [{ id: 8, name: 'East End', code: 'E', is_active: true }], user_count: 1, bill_count: 10, sales: 1250, last_sale_at: null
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

  function openOutlets(row: Cafe = cafe) {
    const fixture = TestBed.createComponent(CafesPage);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    list().flush({ data: [row] });
    fixture.detectChanges();
    const click = (selector: string) => {
      root.querySelector<HTMLButtonElement>(selector)!.click();
      fixture.detectChanges();
    };
    click('.outlet-toggle');
    return { panel: fixture.componentInstance, fixture, root, click };
  }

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

  it('confirms the last outlet, permits cancellation and keeps disabled outlets available for reactivation', () => {
    const auth = TestBed.inject(AuthApi);
    spyOn(auth, 'getCurrentShopId').and.returnValue(8);
    const notify = spyOn(auth, 'notifyShopsChanged');
    const select = spyOn(auth, 'setCurrentShopId');
    const { root, panel, click, fixture } = openOutlets();
    const patch = () => http.expectOne(req => req.method === 'PATCH' && req.url.endsWith('/platform/cafes/2/shops/8'));
    click('.change-access');
    expect(root.querySelector('dialog')?.textContent).toContain('East End');
    expect(root.querySelector('dialog .notice')?.textContent).toContain('last enabled outlet');
    click('.cancel');
    http.expectNone(req => req.method === 'PATCH');
    click('.change-access');
    click('button[type=submit]');
    const disable = patch();
    expect(disable.request.body).toEqual({ is_active: false });
    const disabled = { ...cafe.shops[0], is_active: false };
    disable.flush({ data: disabled });
    expect(auth.hasOutlet()).toBeFalse();
    list().flush({ data: [{ ...cafe, shops: [disabled] }] });
    fixture.detectChanges();
    expect(root.querySelector('.outlet .badge')?.textContent).toContain('Disabled');
    expect(root.querySelectorAll('.outlet button').length).toBe(1);
    expect(panel.count('Active')).toBe(1); // Subscription is independent of the outlet.
    click('.change-access');
    expect(panel.actionLabel).toBe('Enable outlet');
    click('button[type=submit]');
    const enable = patch();
    expect(enable.request.body).toEqual({ is_active: true });
    enable.flush({ data: cafe.shops[0] });
    expect(auth.hasOutlet()).toBeTrue();
    list().flush({ data: [cafe] });
    fixture.detectChanges();
    expect(root.querySelector('.outlet .badge')?.textContent).toContain('Enabled');
    expect(notify).toHaveBeenCalledTimes(2);
    expect(select).not.toHaveBeenCalled();
  });

  it('adds an outlet to the selected café and leaves its users one click away', () => {
    const notify = spyOn(TestBed.inject(AuthApi), 'notifyShopsChanged');
    const { panel, root, fixture, click } = openOutlets();
    click('.outlet-head button');
    panel.form.name = 'Market Road';
    panel.save();
    const addition = http.expectOne(req => req.method === 'POST' && req.url.endsWith('/platform/cafes/2/shops'));
    expect(addition.request.body).toEqual({ name: 'Market Road', address: '', phone: '' });
    const outlet = { id: 9, name: 'Market Road', code: 'M', is_active: true };
    addition.flush({ data: outlet });
    list().flush({ data: [{ ...cafe, shops: [...cafe.shops, outlet] }] });
    fixture.detectChanges();
    const enter = spyOn(panel, 'enter');
    expect(root.querySelectorAll('.outlet').length).toBe(2);
    click('.outlet:last-child button');
    expect(enter).toHaveBeenCalledWith(jasmine.objectContaining({ id: 2 }), 9, 'users');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('leaves outlet access unchanged on failure and prevents duplicate requests', () => {
    const notify = spyOn(TestBed.inject(AuthApi), 'notifyShopsChanged');
    const { panel, click } = openOutlets();
    click('.change-access');
    panel.save();
    panel.save();
    http.expectOne(req => req.method === 'PATCH').flush({ message: 'Try again' }, { status: 409, statusText: 'Conflict' });
    expect(panel.formError).toBe('Try again');
    expect(panel.editor.nativeElement.open).toBeTrue();
    expect(panel.enabledCount(panel.cafes[0])).toBe(1);
    expect(notify).not.toHaveBeenCalled();
    panel.close();
  });

  it('does not disable the current outlet with a draft or discard it when opening its users', () => {
    const auth = TestBed.inject(AuthApi);
    spyOn(auth, 'isSuperAdmin').and.returnValue(true);
    spyOn(auth, 'getCurrentShopId').and.returnValue(8);
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl');
    const cart = TestBed.inject(BillingStore);
    const { panel, click } = openOutlets();
    cart.add({ id: 1, name: 'Tea', price: 20 });
    click('.change-access');
    panel.save();
    expect(panel.formError).toContain('order');
    http.expectNone(req => req.method === 'PATCH');
    panel.close();
    panel.enter(cafe, 8, 'users');
    expect(navigate.calls.mostRecent().args[0].toString()).toBe('/users');
    expect(cart.getItems().length).toBe(1);
  });

  it('rejects disabled or mismatched outlets before asking to discard a draft', () => {
    const auth = TestBed.inject(AuthApi);
    spyOn(auth, 'isSuperAdmin').and.returnValue(true);
    spyOn(auth, 'getCurrentShopId').and.returnValue(12);
    const select = spyOn(auth, 'setCurrentShopId');
    const guard = spyOn(TestBed.inject(DraftGuard), 'discardFor').and.returnValue(false);
    const { panel } = openOutlets();
    panel.enter({ ...cafe, shops: [{ ...cafe.shops[0], is_active: false }] }, 8, 'users');
    panel.enter(cafe, 7, 'billing');
    expect(guard).not.toHaveBeenCalled();
    panel.enter(cafe, 8, 'users');
    expect(guard).toHaveBeenCalledOnceWith('switch shops');
    expect(select).not.toHaveBeenCalled();
  });
});
