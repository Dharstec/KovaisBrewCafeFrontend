import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../environments/environment';
import { sessionInterceptor } from './app.config';
import { AuthApi } from './core/api/auth.api';
import { Shop } from './core/api/shop.api';
import { DEFAULT_RECEIPT_SHOP } from './core/services/printer.service';
import { ShopProfileService } from './core/services/shop-profile.service';

describe('Account and café changes at a shared till', () => {
  const url = environment.apiUrl + '/shops/current';
  const cache = 'kb_receipt_shop_v1';
  const user = {
    user_name: 'owner', role_type: 'Admin', is_super_admin: true, email: 'owner@example.test',
    shop_id: null, default_shop_id: 8, cafe_id: 2, cafe_name: 'River Café'
  };
  const branch = { id: 8, name: 'Riverside', address: 'South Street' } as Shop;
  let auth: AuthApi;
  let client: HttpClient;
  let http: HttpTestingController;
  let profile: ShopProfileService;

  beforeEach(() => {
    const storage = new Map<string, string>();
    spyOn(Storage.prototype, 'getItem').and.callFake(key => storage.get(key) ?? null);
    spyOn(Storage.prototype, 'setItem').and.callFake((key, value) => { storage.set(key, value); });
    spyOn(Storage.prototype, 'removeItem').and.callFake(key => { storage.delete(key); });
    TestBed.configureTestingModule({ providers: [
      provideRouter([]), provideHttpClient(withInterceptors([sessionInterceptor])), provideHttpClientTesting()
    ] });
    auth = TestBed.inject(AuthApi);
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
    profile = TestBed.inject(ShopProfileService);
    auth.saveSession({ accessToken: 'first', user_data: user });
    auth.setCurrentShopId(8, { id: 2, name: 'River Café' });
  });

  afterEach(() => http.verify());

  it('ignores legacy defaults and shop permissions when signing in as Super Admin', () => {
    auth.saveSession({ accessToken: 'owner', user_data: {
      ...user, menu: { side_menu: { Billing: true, Material: true } }
    } });
    expect(auth.getCurrentShopId()).toBe(0);
    expect(localStorage.getItem('shop_id')).toBeNull();
    expect(auth.getMenu()).toEqual({});
  });

  it('keeps the selected outlet off platform and personal account requests', () => {
    for (const path of ['/platform/cafes', '/me/password', '/users', '/roles', '/shops/current']) {
      const endpoint = environment.apiUrl + path;
      client.get(endpoint).subscribe();
      const request = http.expectOne(endpoint);
      expect(request.request.headers.get('Authorization')).toBe('Bearer first');
      expect(request.request.headers.get('X-Shop-Id')).toBe(
        ['/platform/cafes', '/me/password'].includes(path) ? null : '8');
      request.flush({});
    }
  });

  it('keeps an outlet admin in the assigned outlet even when asked to switch', () => {
    auth.saveSession({ accessToken: 'staff', user_data: { ...user, is_super_admin: false, shop_id: 8 } });
    auth.setCurrentShopId(11, { id: 4, name: 'Hill Café' });
    expect(auth.getCurrentShopId()).toBe(8);
    expect(localStorage.getItem('shop_id')).toBe('8');
    expect(auth.getUser().cafe_id).toBe(2);
  });

  it('starts an owner without an active outlet on the platform without defaulting to shop 1', () => {
    auth.saveSession({ accessToken: 'platform', user_data: { ...user, default_shop_id: null } });
    expect(auth.hasOutlet()).toBeFalse();
    auth.setCurrentShopId(12, { id: 3, name: 'River Café' });
    expect(auth.hasOutlet()).toBeTrue();
    expect(auth.getCurrentShopId()).toBe(12);
  });

  it('keeps the owner signed in and returns to Cafés after an outlet is disabled elsewhere', async () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate');
    const read = firstValueFrom(client.get(url));
    http.expectOne(url).flush({code: 'SHOP_UNAVAILABLE'}, { status: 403, statusText: 'Forbidden' });
    await expectAsync(read).toBeRejected();
    expect(navigate).toHaveBeenCalledWith(['/cafes']);
    expect(auth.hasOutlet()).toBeFalse();
    expect(auth.isLoggedIn()).toBeTrue();
  });

  it('blocks a stale tab before its storage event arrives', async () => {
    localStorage.setItem('shop_id', '9');
    await expectAsync(firstValueFrom(client.post(url, {}))).toBeRejectedWithError(/shop changed/);
    http.expectNone(url);
  });

  it('drops late responses and never logs a new account out for an old request', async () => {
    const read = firstValueFrom(client.get(url));
    const first = http.expectOne(url);
    expect(first.request.headers.get('X-Shop-Id')).toBe('8');
    const expired = firstValueFrom(client.get(url));
    const second = http.expectOne(url);
    const navigate = spyOn(TestBed.inject(Router), 'navigate');
    auth.logout();
    auth.saveSession({ accessToken: 'second', user_data: { ...user, cafe_id: 4 } });
    first.flush({ data: branch });
    second.flush({}, { status: 401, statusText: 'Expired' });
    await expectAsync(read).toBeRejectedWithError(/shop changed/);
    await expectAsync(expired).toBeRejectedWithError(/shop changed/);
    expect(localStorage.getItem('token')).toBe('second');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('clears the active session and its offline copy for a current 401', async () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate');
    profile.remember(branch);
    const read = firstValueFrom(client.get(url));
    http.expectOne(url).flush({}, { status: 401, statusText: 'Expired' });
    await expectAsync(read).toBeRejected();
    expect(navigate).toHaveBeenCalledWith(['/login']);
    expect(localStorage.getItem(cache)).toBeNull();
    expect(auth.isCurrentSession()).toBeTrue();
    expect(await profile.receipt()).toEqual(DEFAULT_RECEIPT_SHOP);
  });

  it('rejects an unscoped or foreign cache entry and uses only the active café when offline', async () => {
    for (const entry of [{}, { cafeId: 5, cafeName: user.cafe_name }]) {
      localStorage.setItem(cache, JSON.stringify({ ...entry, shopId: 8, receipt: { name: 'Other' } }));
      const pending = profile.receipt();
      http.expectOne(url).error(new ProgressEvent('error'));
      expect(await pending).toEqual({ ...DEFAULT_RECEIPT_SHOP, name: user.cafe_name });
    }
  });

  it('loads a fresh profile after switching cafés and discards the old response', async () => {
    const old = profile.receipt();
    const previous = http.expectOne(url);
    auth.setCurrentShopId(11, { id: 4, name: 'Hill Café' });
    const active = profile.receipt();
    const current = http.expectOne(url);
    current.flush({ data: { id: 11, cafe_id: 4, name: 'Hill North' } });
    expect((await active).name).toBe('Hill North');
    previous.flush({ data: branch });
    await expectAsync(old).toBeRejectedWithError(/shop changed/);
    expect((await profile.receipt()).name).toBe('Hill North');
    expect(localStorage.getItem(cache)).not.toContain('Riverside');
  });

  it('preserves the latest saved receipt against a pending profile refresh', async () => {
    const pending = profile.refresh();
    const req = http.expectOne(url);
    profile.remember({ ...branch, receipt_title: 'River North' });
    req.flush({ data: branch });
    expect((await pending).name).toBe('River North');
    expect((await profile.receipt()).name).toBe('River North');
  });

  it('accepts a signed-in legacy shop without printing another business when offline', async () => {
    auth.saveSession({ accessToken: 'legacy', user_data: { ...user, is_super_admin: false, cafe_id: undefined, cafe_name: undefined, shop_id: 8 } });
    const pending = profile.refresh();
    http.expectOne(url).error(new ProgressEvent('error'));
    expect(await pending).toEqual(DEFAULT_RECEIPT_SHOP);
    profile.remember(branch);
    expect((await profile.receipt()).name).toBe(branch.name);
  });
});
