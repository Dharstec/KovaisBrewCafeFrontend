import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PrinterSettingsService } from '../../core/services/printer-settings.service';
import { ReceiptPrintService } from '../../core/services/receipt-print.service';
import { PlatformSettingsPage } from './platform-settings.page';

describe('Super Admin account and outlet details', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  const shop = { id: 7, name: 'North Market', code: 'NM', receipt_footer: 'Come again' };
  const saved = new Map<string, string | null>();

  beforeEach(async () => {
    for (const key of ['user', 'token', 'shop_id']) saved.set(key, localStorage.getItem(key));
    localStorage.setItem('token', 'owner-test');
    localStorage.setItem('shop_id', '7');
    localStorage.setItem('user', JSON.stringify({
      role_type: 'Admin', is_super_admin: true, user_name: 'Owner', cafe_name: 'River Café',
    }));
    const failPrinter = () => { throw new Error('A Super Admin page initialized a printer service'); };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        provideRouter([
          { path: 'account', component: PlatformSettingsPage, data: { platformTab: 'account' } },
          { path: 'outlet-details', component: PlatformSettingsPage, data: { platformTab: 'receipt' } },
        ]),
        { provide: PrinterSettingsService, useFactory: failPrinter },
        { provide: ReceiptPrintService, useFactory: failPrinter },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    for (const [key, value] of saved) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
    http.verify();
  });

  function expectIsolated(el: HTMLElement) {
    expect(el.querySelectorAll('a').length).toBe(1);
    expect(el.querySelector('a')?.getAttribute('href')).toMatch(/\/cafes$/);
    expect(el.querySelector('.ui-tabs, .paper, app-pos58-setup')).toBeNull();
    expect(el.textContent).not.toMatch(/printer|test print|preview|billing|rawbt/i);
  }

  it('only loads the password form on account, even with outlet and device query parameters', async () => {
    localStorage.setItem('shop_id', '0');
    await harness.navigateByUrl('/account?tab=printer&outlet=7', PlatformSettingsPage);
    await harness.fixture.whenStable();
    const el = harness.routeNativeElement!;
    expectIsolated(el);
    expect(el.querySelector('#sh-name')).toBeNull();
    expect(el.textContent).toContain('Super Admin');
    http.expectNone(() => true);
    const submit = el.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(submit.disabled).toBeTrue();
    for (const [id, value] of [['pw-cur', 'old-password'], ['pw-new', 'new-password-1'], ['pw-again', 'new-password-1']]) {
      const input = el.querySelector<HTMLInputElement>('#' + id)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    harness.detectChanges();
    expect(submit.disabled).toBeFalse();
    submit.click();
    const req = http.expectOne(r => r.method === 'POST' && r.url.endsWith('/me/password'));
    expect(req.request.body).toEqual({ current_password: 'old-password', new_password: 'new-password-1' });
    req.flush({ accessToken: 'updated-test' });
    expect(localStorage.getItem('token')).toBe('updated-test');
  });

  it('edits only the chosen outlet, with no password form or sample receipt', async () => {
    const page = await harness.navigateByUrl('/outlet-details?outlet=7&tab=account', PlatformSettingsPage);
    http.expectOne(r => r.url.endsWith('/shops/current')).flush({ data: shop });
    harness.detectChanges();
    const el = harness.routeNativeElement!;
    expectIsolated(el);
    expect(el.querySelector('#pw-cur')).toBeNull();
    expect(el.querySelector('.identity')?.textContent).toContain('River Café · North Market (NM)');
    expect(el.querySelector('#sh-name')).toBeTruthy();
    expect(page.shopForm.receipt_footer).toBe('Come again');
    page.shopForm.receipt_footer = ' Welcome back ';
    page.saveShop();
    const req = http.expectOne(r => r.method === 'PUT' && r.url.endsWith('/shops/7'));
    expect(req.request.body.receipt_footer).toBe('Welcome back');
    req.flush({ data: { ...shop, receipt_footer: 'Welcome back' } });
  });

  it('does not fetch an unselected outlet or render a mismatched response', async () => {
    await harness.navigateByUrl('/outlet-details?outlet=9', PlatformSettingsPage);
    http.expectNone(() => true);
    await harness.navigateByUrl('/outlet-details?outlet=7', PlatformSettingsPage);
    http.expectOne(r => r.url.endsWith('/shops/current')).flush({ data: { ...shop, id: 9 } });
    harness.detectChanges();
    expect(harness.routeNativeElement!.querySelector('form')).toBeNull();
  });

  it('blocks a stale edit when the selected outlet changes in another tab', async () => {
    const page = await harness.navigateByUrl('/outlet-details?outlet=7', PlatformSettingsPage);
    http.expectOne(r => r.url.endsWith('/shops/current')).flush({ data: shop });
    localStorage.setItem('shop_id', '9');
    page.saveShop();
    expect(page.shop).toBeNull();
    http.expectNone(() => true);
  });
});
