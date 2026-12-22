import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { AuthApi } from '../../core/api/auth.api';
import { Bill } from '../../core/models/bill.model';
import { ReceiptPrintService } from '../../core/services/receipt-print.service';
import { BillingStore } from '../../core/state/billing.store';
import { PendingPage } from '../pending/pending.page';
import { BillingPage } from './billing.page';
import { DraftGuard } from './draft.guard';

@Component({ standalone: true, template: '' })
class OtherPage {}

describe('Unfinished orders at a shared till', () => {
  let router: Router;
  let http: HttpTestingController;
  let guard: DraftGuard;
  let store: BillingStore;
  let harness: RouterTestingHarness;
  let confirm: jasmine.Spy;
  let loggedIn: boolean;
  let appWindow: EventTarget;

  const coffee = {
    id: 7, price: 30, name: 'Coffee', is_available: true, category_id: 1, category: 'Coffee',
    is_manual_price: false, has_addons: false, shortcut_key: null, image_url: null
  };
  const held = {
    id: 5, status: 'PENDING', order_type: 'DINE_IN', customer_name: 'Table 3',
    items: [{ productId: 7, price: 30, name: 'Coffee', qty: 1 }]
  } as Bill;

  const pending = (end: string) => http.expectOne(req => req.url.endsWith(end));
  const wouldWarn = () => !appWindow.dispatchEvent(new Event('beforeunload', { cancelable: true }));

  beforeEach(async () => {
    loggedIn = true;
    confirm = spyOn(window, 'confirm').and.returnValue(false);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          routes.find(route => route.path === 'billing')!,
          { path: 'pending', component: PendingPage },
          { path: '**', component: OtherPage }
        ]),
        provideHttpClient(), provideHttpClientTesting(),
        { provide: AuthApi, useValue: {
          isLoggedIn: () => loggedIn, isAdmin: () => true, isSuperAdmin: () => false, isManagerOrAdmin: () => true
        } },
        { provide: ReceiptPrintService, useValue: { enabled: false, autoPrint: false } }
      ]
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    // Keep synthetic unload events isolated from the Karma runner.
    appWindow = new EventTarget();
    const view = spyOnProperty(document, 'defaultView').and.returnValue(appWindow as Window & typeof globalThis);
    guard = TestBed.inject(DraftGuard);
    view.and.callThrough();
    store = TestBed.inject(BillingStore);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  async function billing() {
    const page = await harness.navigateByUrl('/billing', BillingPage);
    pending('/products_billing').flush([coffee]);
    pending('/category_billing').flush({ data: [] });
    return page;
  }

  it('recovers from a failed menu load in place without losing draft items', async () => {
    store.load(held.items, held.id, held.customer_name);
    const page = await harness.navigateByUrl('/billing', BillingPage);
    const empty = () => harness.routeNativeElement!.querySelector<HTMLElement>('.products-empty');
    expect(empty()?.innerText).toContain('Loading menu');
    pending('/products_billing').error(new ProgressEvent('error'));
    pending('/category_billing').error(new ProgressEvent('error'));
    harness.detectChanges();
    expect(empty()?.innerText).toContain('Check the internet connection');
    empty()!.querySelector('button')!.click();
    pending('/products_billing').flush([coffee]);
    pending('/category_billing').flush({ data: [{ id: 1, name: 'Coffee' }] });
    harness.detectChanges();
    expect(empty()).toBeNull();
    expect(page.products.length).toBe(1);
    expect(page.categories.length).toBe(2);
    expect(page.itemCount).toBe(1);
  });

  it('warns on close even on another page, keeping items and customer in memory until cleared', async () => {
    const page = await billing();
    expect(wouldWarn()).toBeFalse();
    page.addProduct(coffee);
    page.customerName = 'Table 3';
    expect(wouldWarn()).toBeTrue();
    await router.navigateByUrl('/dashboard');
    expect(confirm).not.toHaveBeenCalled();
    expect(wouldWarn()).toBeTrue();
    const resumed = await billing();
    expect(resumed.customerName).toBe('Table 3');
    resumed.confirmClear();
    expect(resumed.itemCount).toBe(1);
    confirm.and.returnValue(true);
    resumed.confirmClear();
    expect(wouldWarn()).toBeFalse();
  });

  it('asks before losing checkout details, signing out or changing shops', async () => {
    const page = await billing();
    page.addProduct(coffee);
    page.selectPayment('CASH');
    page.setTendered(100);
    expect(await router.navigateByUrl('/dashboard')).toBeFalse();
    expect(guard.discardFor('switch shops')).toBeFalse();
    expect(guard.discardFor('sign out')).toBeFalse();
    expect(page.cashTendered).toBe(100);
    expect(page.itemCount).toBe(1);
    confirm.and.returnValue(true);
    expect(guard.discardFor('switch shops')).toBeTrue();
    expect(wouldWarn()).toBeFalse();
    expect(store.getItems()).toEqual([]);
    expect(await router.navigateByUrl('/dashboard')).toBeTrue();
    expect(confirm).toHaveBeenCalledTimes(4);
  });

  it('lets an expired session sign out without a prompt and clears the previous customer', async () => {
    const page = await billing();
    page.addProduct(coffee);
    page.customerName = 'Table 3';
    page.billDate = '2026-12-18';
    expect(await router.navigateByUrl('/dashboard')).toBeFalse();
    loggedIn = false;
    expect(await router.navigateByUrl('/login')).toBeTrue();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(wouldWarn()).toBeFalse();
    expect(store.getCustomerName()).toBe('');
    expect(store.getItems()).toEqual([]);
  });

  it('blocks navigation and edits while saving, then releases the cart once checkout succeeds', async () => {
    const page = await billing();
    page.addProduct(coffee);
    page.selectPayment('UPI');
    page.completeBill();
    harness.detectChanges();
    expect(harness.routeNativeElement!.querySelector('.pos')!.hasAttribute('inert')).toBeTrue();
    expect(await router.navigateByUrl('/dashboard')).toBeFalse();
    expect(guard.discardFor('sign out')).toBeFalse();
    page.completeBill();
    page.savePending();
    page.addProduct(coffee);
    page.onKeyDown(new KeyboardEvent('keydown', { key: 'Delete' }));
    expect(page.itemCount).toBe(1);
    pending('/bills/checkout').flush({ success: true, bill: { id: 7, grand_total: 30 } });
    pending('/products_billing').flush([coffee]);
    expect(await router.navigateByUrl('/dashboard')).toBeTrue();
    expect(confirm).not.toHaveBeenCalled();
    expect(wouldWarn()).toBeFalse();
  });

  it('retries a dropped hold with the original local ID, then releases it for a new order', async () => {
    const page = await billing();
    page.addProduct(coffee);
    page.savePending();
    expect(await router.navigateByUrl('/dashboard')).toBeFalse();
    const request = pending('/bills');
    const localId = request.request.body.local_id;
    expect(localId).toBeTruthy();
    request.error(new ProgressEvent('error'));
    expect(page.itemCount).toBe(1);
    expect(page.isSaving).toBeFalse();
    page.savePending();
    const retry = pending('/bills');
    expect(retry.request.body.local_id).toBe(localId);
    retry.flush({ bill_id: held.id, bill: held, replayed: true });
    expect(page.itemCount).toBe(0);
    expect(wouldWarn()).toBeFalse();
    expect(store.saleId()).not.toBe(localId);
  });

  it('reopening a held order resumes its edits instead of overwriting them', async () => {
    store.load(held.items, held.id, held.customer_name);
    store.setQty(0, 2);
    const page = await harness.navigateByUrl('/pending', PendingPage);
    pending('/pending').flush([held]);
    const navigate = spyOn(router, 'navigate').and.resolveTo(true);
    page.edit({ ...held, id: 9 });
    expect(navigate).not.toHaveBeenCalled();
    page.edit(held);
    expect(navigate).toHaveBeenCalledWith(['/billing']);
    expect(store.getItems()[0].qty).toBe(2);
    const resumed = await billing();
    resumed.savePending();
    pending('/bills/5').flush({ bill_id: 5 });
    expect(store.getBillId()).toBeNull();
    expect(wouldWarn()).toBeFalse();
  });
});
