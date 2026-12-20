import { Component, Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideCharts, withDefaultRegisterables } from 'ng2-charts';

import { DayClosePage } from './day-close/day-close.page';
import { ReportsPage } from './reports/reports.page';
import { SettingsPage } from './settings/settings.page';
import { ProductsPage } from './products/products.page';
import { CompletedPage } from './completed/completed.page';
import { DashboardPage } from './dashboard/dashboard.page';
import { BillingPage } from './billing/billing.page';
import { ReceiptPrintService } from '../core/services/receipt-print.service';

/*
 * Renders each new or rebuilt page with realistic API answers (no server),
 * so template mistakes that only show at runtime fail here instead of at the till.
 */

@Component({ standalone: true, template: '' })
class BlankPage {}

const BILL = {
  id: 101, shop_id: 1, status: 'COMPLETED', token_no: 7, order_type: 'TAKEAWAY', customer_name: 'Ravi',
  subtotal: 200, discount_amount: 20, coupon_code: 'WELCOME', coupon_discount: 20, grand_total: 180,
  payment_mode: 'SPLIT', cash_amount: 100, upi_amount: 80, card_amount: 0, cash_tendered: 100,
  created_at: '2026-12-20T09:15:00', created_by_name: 'Priya', completed_at: '2026-12-20T09:16:00',
  completed_by_name: 'Priya', cancel_reason: null, cancelled_at: null, cancelled_by_name: null,
  print_count: 1, local_id: 'x', items: [{ productId: 1, name: 'Filter Coffee', price: 100, qty: 2 }],
};
const VOID_BILL = { ...BILL, id: 102, status: 'VOID', cancel_reason: 'Billed twice', cancelled_by_name: 'Admin', cancelled_at: '2026-12-20T10:00:00' };

const REPORT = {
  date: '2026-12-20', shop: { id: 1, name: 'Kovais Brew Cafe' }, bills: 2, gross: 400, discounts: 20, net: 380,
  avg_bill: 190, cash: 300, upi: 80, card: 0, coupon_bills: 1, void_count: 1, void_amount: 180,
  cancelled_count: 0, pending_count: 1, first_bill: 101, last_bill: 103,
  first_at: '2026-12-20T09:15:00', last_at: '2026-12-20T18:00:00',
  by_order_type: [{ order_type: 'DINE_IN', bills: 1, amount: 200 }, { order_type: 'TAKEAWAY', bills: 1, amount: 180 }],
  top_items: [{ name: 'Filter Coffee', qty: 4, amount: 400 }],
  expenses: { recorded: 50, paid_all_modes: 50, cash_paid: 50 },
};
const SHOP = {
  id: 1, code: 'SHOP1', name: 'Kovais Brew Cafe', address: 'Saravanampatti, Coimbatore', phone: '+91 63690 46081',
  gstin: null, fssai_no: null, receipt_title: "KOVAI'S BREW CAFÉ", receipt_footer: 'Thank you! Visit again',
  receipt_social: '@kovaisbrewcafe', is_active: true,
};

/** A plausible answer for every endpoint these pages call. */
function answer(req: TestRequest): unknown {
  const url = req.request.url.replace(/^https?:\/\/[^/]+\/api/, '');
  const method = req.request.method;
  if (url === '/day-close' && method === 'GET') {
    return { date: '2026-12-20', report: REPORT,
      cash: { opening_cash: 0, cash_sales: 300, cash_expenses: 50, expected_cash: 250, counted_cash: null, variance: null },
      closing: null, previous_close: { date: '2026-12-19', counted_cash: 1000 }, can_close: true };
  }
  if (url === '/day-close' && method === 'POST') {
    return { message: 'Day closed', date: '2026-12-20', report: REPORT,
      cash: { opening_cash: 1000, cash_sales: 300, cash_expenses: 50, expected_cash: 1250, counted_cash: 1240, variance: -10 },
      closing: { id: 1, business_date: '2026-12-20', opening_cash: 1000, cash_sales: 300, cash_expenses: 50, expected_cash: 1250,
        counted_cash: 1240, variance: -10, total_sales: 380, total_bills: 2, notes: 'short', closed_by_name: 'Admin',
        closed_at: '2026-12-20T22:00:00', updated_at: null } };
  }
  if (url === '/day-close/history') {
    return { data: [{ id: 1, business_date: '2026-12-19', opening_cash: 500, cash_sales: 900, cash_expenses: 100, expected_cash: 1300,
      counted_cash: 1300, variance: 0, total_sales: 1500, total_bills: 9, notes: null, closed_by_name: 'Priya',
      closed_at: '2026-12-19T22:00:00', updated_at: null }] };
  }
  if (url === '/shops/current') return { status: 'success', data: SHOP };
  if (url.startsWith('/shops/')) return { status: 'success', data: SHOP };
  if (url === '/category') return { success: true, data: [{ id: 1, name: 'Coffee', product_count: 2 }, { id: 2, name: 'Snacks', product_count: 0 }] };
  if (url === '/products') {
    return { data: [
      { id: 1, name: 'Filter Coffee', price: 30, image_url: null, category_id: 1, category_name: 'Coffee', is_sellable: true,
        is_manual_price: false, is_active: true, is_available: true, shortcut_key: 'fc', addon_count: 1 },
      { id: 2, name: 'Plum Cake', price: 0, image_url: null, category_id: 1, category_name: 'Coffee', is_sellable: true,
        is_manual_price: true, is_active: true, is_available: false, shortcut_key: null, addon_count: 0 },
    ], page: 1, limit: 25, total: 2, totalPages: 1 };
  }
  if (/^\/products\/\d+\/addons$/.test(url)) return [{ id: 9, name: 'Extra shot', price: '20.00' }];
  if (url === '/products_billing') {
    return [
      { id: 1, name: 'Filter Coffee', price: 30, image_url: null, category_id: 1, category: 'Coffee', is_manual_price: false, is_available: true, shortcut_key: 'fc', has_addons: false },
      { id: 3, name: 'Cappuccino', price: 120, image_url: null, category_id: 1, category: 'Coffee', is_manual_price: false, is_available: true, shortcut_key: 'cp', has_addons: true },
    ];
  }
  if (url === '/category_billing') return { success: true, data: [{ id: 1, name: 'Coffee' }] };
  if (url === '/completed') {
    return { data: [BILL, VOID_BILL], total: 2, page: 1, totalPages: 1,
      summary: { cash_total: 100, upi_total: 80, card_total: 0, grand_total: 180, void_total: 180, void_count: 1 } };
  }
  if (/^\/bills\/\d+$/.test(url)) {
    return { ...BILL, audit: [
      { id: 1, action: 'COMPLETED', reason: null, user_name: 'Priya', created_at: '2026-12-20T09:16:00' },
      { id: 2, action: 'REPRINTED', reason: null, user_name: 'Priya', created_at: '2026-12-20T09:20:00' },
    ] };
  }
  if (url === '/reports/sales') {
    return { start: '2026-12-20', end: '2026-12-20',
      summary: { bills: 2, items_sold: 5, gross: 400, discounts: 20, net: 380, avg_bill: 190, cash: 300, upi: 80, card: 0,
        coupon_bills: 1, void_count: 1, void_amount: 180, cancelled_count: 0, expenses: 50, net_after_expenses: 330 },
      by_payment: [{ payment_mode: 'CASH', bills: 1, amount: 200 }, { payment_mode: 'SPLIT', bills: 1, amount: 180 }],
      by_order_type: [{ order_type: 'DINE_IN', bills: 1, amount: 200 }],
      daily: [{ day: '2026-12-19', bills: 1, gross: 200, discounts: 0, net: 200, cash: 200, upi: 0, card: 0 },
              { day: '2026-12-20', bills: 1, gross: 200, discounts: 20, net: 180, cash: 100, upi: 80, card: 0 }] };
  }
  if (url === '/reports/items') {
    return { start: '', end: '', total: 400, data: [
      { product_id: 1, name: 'Filter Coffee', category: 'Coffee', qty: 4, amount: 300, bills: 2, share: 75 },
      { product_id: null, name: 'Extra shot', category: 'Add-ons', qty: 5, amount: 100, bills: 2, share: 25 }] };
  }
  if (url === '/reports/categories') return { start: '', end: '', total: 400, data: [{ category: 'Coffee', items: 1, qty: 4, amount: 400, bills: 2, share: 100 }] };
  if (url === '/reports/hourly') return { start: '', end: '', data: Array.from({ length: 24 }, (_, h) => ({ hour: h, bills: h === 9 || h === 11 ? 2 : 0, net: h === 9 ? 380 : h === 11 ? 100 : 0 })) };
  if (url === '/reports/staff') return { start: '', end: '', data: [{ user_name: 'Priya', bills: 2, net: 380, discounts: 20, cash: 300, avg_bill: 190, voids: 1, void_amount: 180, cancels: 0 }] };
  if (url === '/reports/voids') return { start: '', end: '', data: [{ id: 102, token_no: 8, status: 'VOID', customer_name: null, order_type: 'DINE_IN', subtotal: 180, grand_total: 180, payment_mode: 'CASH', cancel_reason: 'Billed twice', cancelled_by_name: 'Admin', cancelled_at: '2026-12-20T10:00:00', created_at: '2026-12-20T09:00:00', created_by_name: 'Priya', completed_by_name: 'Priya' }] };
  if (url === '/reports/audit') return { start: '', end: '', data: [{ id: 5, bill_id: 101, action: 'EDITED', reason: 'Wrong item', details: { before: { grand_total: 200 }, after: { grand_total: 180 } }, user_name: 'Admin', created_at: '2026-12-20T11:00:00' }] };
  if (url === '/dashboard/summary') {
    return { today_sales: 380, today_bills: 2, avg_bill: 190, cash_total: 300, upi_total: 80, card_total: 0, discount_total: 20,
      void_count: 1, void_total: 180, pending_bills: 1, products: 12, products_sold_out: 1, categories: 3 };
  }
  if (url === '/dashboard/hourly_sales') return [{ time_range: '09:00 - 10:00', item_name: 'Filter Coffee', total_count: 4 }];
  if (url === '/dashboard/sales_chart') return [{ item_name: 'Filter Coffee', total_count: 4 }];
  if (url === '/dashboard/payment_breakdown') return [{ payment_mode: 'CASH', bill_count: 1, total_amount: 200 }];
  if (url === '/dashboard/daily_spend') return { total_spend: 50, breakdown: [{ reason: 'Milk', total: 50 }], records: [{ reason: 'Milk', amount: 50, time: '08:00' }] };
  if (url === '/dashboard/range_summary') {
    return { start: '2026-12-20', end: '2026-12-20', total_sales: 380, total_bills: 2, cash_total: 300, upi_total: 80, card_total: 0,
      total_spend: 50, net_profit: 330, daily_sales: [{ day: '2026-12-20', sales: 380, bills: 2 }], daily_spend: [{ day: '2026-12-20', spend: 50 }],
      spend_breakdown: [{ reason: 'Milk', total: 50, count: 1 }] };
  }
  throw new Error(`No mock answer for ${method} ${url}`);
}

describe('Pages render with realistic data', () => {
  let http: HttpTestingController;
  const saved: Record<string, string | null> = {};

  beforeEach(() => {
    for (const k of ['user', 'token', 'shop_id', 'kb_printer_settings_v1', 'kb_receipt_shop_v1']) saved[k] = localStorage.getItem(k);
    localStorage.setItem('user', JSON.stringify({ user_id: 1, user_name: 'Admin', role_type: 'Admin', shop_id: null, menu: { side_menu: { Billing: true, Material: true } } }));
    localStorage.setItem('token', 'test');
    localStorage.setItem('shop_id', '1');
    // Never print paper from a test.
    localStorage.setItem('kb_printer_settings_v1', JSON.stringify({ method: 'none' }));

    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: BlankPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideCharts(withDefaultRegisterables()),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    for (const [k, v] of Object.entries(saved)) {
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
    }
  });

  /** Answer every pending request (and the ones those answers trigger). */
  async function settle<T>(f: ComponentFixture<T>) {
    for (let round = 0; round < 6; round++) {
      f.detectChanges();
      await new Promise(r => setTimeout(r, 0));   // let promises (shop profile, router) run
      const pending = http.match(() => true);
      if (!pending.length) break;
      for (const r of pending) r.flush(answer(r) as any);
    }
    f.detectChanges();
  }

  async function render<T>(type: Type<T>) {
    const f = TestBed.createComponent(type);
    await settle(f);
    return { f, el: f.nativeElement as HTMLElement, c: f.componentInstance };
  }

  it('day close shows the Z figures, counts the drawer and closes the day', async () => {
    const { f, el, c } = await render(DayClosePage);
    expect(el.textContent).toContain('Net sales');
    expect(el.textContent).toContain('held bill');
    expect(c.openingCash).toBe(1000);                 // from the last close
    expect(c.expectedCash).toBe(1250);                // 1000 + 300 − 50
    c.countedCash = 1240;
    f.detectChanges();
    expect(c.varianceLabel).toContain('Short by');
    c.closeDay();                                     // needs a note when it does not match
    expect(c.saveError).toContain('note');
    c.notes = 'short';
    c.counts[500] = 2; c.counts[200] = 1;
    expect(c.counterTotal).toBe(1200);
    c.closeDay();
    const post = http.expectOne(r => r.method === 'POST' && r.url.endsWith('/day-close'));
    expect(post.request.body).toEqual(jasmine.objectContaining({ opening_cash: 1000, counted_cash: 1240, notes: 'short' }));
    post.flush(answer(post) as any);
    await settle(f);
    expect(c.history.length).toBe(1);
  });

  it('day close builds a Z report for the receipt printer', async () => {
    const { c } = await render(DayClosePage);
    const printer = TestBed.inject(ReceiptPrintService);
    spyOnProperty(printer, 'enabled', 'get').and.returnValue(true);
    const printDoc = spyOn(printer, 'printDoc').and.resolveTo();
    await c.printZ();
    const doc = printDoc.calls.mostRecent().args[0];
    expect(doc.title).toBe('X REPORT');               // not closed yet
    const labels = doc.sections.flatMap(s => s.rows.map(r => r.label));
    expect(labels).toContain('NET SALES');
    expect(labels).toContain('EXPECTED IN DRAWER');
  });

  it('reports render every tab', async () => {
    const { f, el, c } = await render(ReportsPage);
    expect(el.textContent).toContain('Net sales');
    expect(el.textContent).toContain('Day by day');
    for (const tab of ['items', 'categories', 'hourly', 'staff', 'voids', 'audit', 'bills'] as const) {
      c.setTab(tab);
      await settle(f);
      expect(c.error).withContext(tab).toBe('');
    }
    c.setTab('hourly');
    await settle(f);
    expect(c.hourlyRows.map(h => h.hour)).toEqual([9, 10, 11]);   // opening hours only
    expect(c.busiestHour?.hour).toBe(9);
    c.setTab('audit');
    await settle(f);
    expect(el.textContent).toContain('₹200 → ₹180');
    c.setTab('bills');
    await settle(f);
    expect(el.textContent).toContain('#101');
  });

  it('settings show printer, receipt and password tabs', async () => {
    const { f, el, c } = await render(SettingsPage);
    expect(el.textContent).toContain('How this device prints');
    c.setMethod('rawbt');
    f.detectChanges();
    expect(c.dirty).toBeTrue();
    c.onPaperChange(80);
    expect(c.s.columns).toBe(48);
    f.ngZone!.run(() => c.setTab('receipt'));   // as a click would
    await settle(f);
    expect(el.textContent).toContain('Printed on every receipt');
    expect(el.querySelector('.paper')?.textContent).toContain('Saravanampatti');
    f.ngZone!.run(() => c.setTab('account'));   // as a click would
    await settle(f);
    c.currentPassword = 'old-password'; c.newPassword = 'new-password-1'; c.confirmPassword = 'new-password-1';
    expect(c.canChangePassword).toBeTrue();
  });

  it('menu lists items, opens the editor with add-ons and the categories tab', async () => {
    const { f, el, c } = await render(ProductsPage);
    expect(el.textContent).toContain('Filter Coffee');
    expect(el.textContent).toContain('Sold out');
    c.openEdit(c.products[0]);
    await settle(f);
    expect(c.addons.length).toBe(1);
    expect(el.textContent).toContain('Extra shot');
    c.closeForm();
    c.setTab('categories');
    await settle(f);
    expect(el.textContent).toContain('Snacks');
  });

  it('bills page shows completed and voided bills, history and the edit dialog', async () => {
    const { f, el, c } = await render(CompletedPage);
    expect(el.textContent).toContain('Token 7');
    expect(el.textContent).toContain('Billed twice');

    // Picking a payment filter reloads with the new value (not the old one).
    const select = el.querySelector('select[aria-label="Payment mode"]') as HTMLSelectElement;
    select.value = 'UPI';
    select.dispatchEvent(new Event('change'));
    const filtered = http.expectOne(r => r.url.endsWith('/completed'));
    expect(filtered.request.params.get('payment_mode')).toBe('UPI');
    filtered.flush(answer(filtered) as any);
    await settle(f);

    c.openHistory(c.bills[0]);
    await settle(f);
    expect(el.textContent).toContain('Receipt reprinted');
    c.closeHistory();
    c.openEdit(c.bills[0]);
    await settle(f);
    expect(c.editTotal).toBe(180);                    // 200 − the 20 discount it had
    expect(c.editSplitOk).toBeTrue();
  });

  it('billing takes cash with change, and a retry after a dropped connection reuses the sale id', async () => {
    const { f, c } = await render(BillingPage);
    const coffee = c.products.find(p => p.id === 1)!;
    c.addProduct(coffee);
    c.addProduct(coffee);
    f.detectChanges();
    expect(c.subtotal).toBe(60);
    c.selectPayment('CASH');
    expect(c.tenderOptions).toEqual([60, 100, 500, 2000]);
    c.setTendered(100);
    expect(c.changeDue).toBe(40);

    c.completeBill();
    let req = http.expectOne(r => r.url.endsWith('/bills/checkout'));
    const saleId = req.request.body.local_id;
    expect(saleId).toBeTruthy();
    expect(req.request.body).toEqual(jasmine.objectContaining({
      payment_mode: 'CASH', cash_tendered: 100, order_type: 'DINE_IN',
      items: [jasmine.objectContaining({ productId: 1, qty: 2, price: 30 })],
    }));
    req.error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    expect(c.errorMsg).toContain('not be charged twice');
    expect(c.cart.length).toBe(1);                    // nothing lost

    c.completeBill();
    req = http.expectOne(r => r.url.endsWith('/bills/checkout'));
    expect(req.request.body.local_id).toBe(saleId);   // same sale: the server bills it once
    req.flush({ success: true, replayed: false, bill: { ...BILL, id: 201, payment_mode: 'CASH', grand_total: 60,
      cash_amount: null, upi_amount: null, card_amount: null, cash_tendered: 100, items: [{ productId: 1, name: 'Filter Coffee', price: 30, qty: 2 }] } });
    await settle(f);
    expect(c.lastBill?.id).toBe(201);
    expect(c.lastChange).toBe(40);
    expect(c.cart.length).toBe(0);
  });

  it('billing takes the new price when the server says the price changed', async () => {
    const { f, c } = await render(BillingPage);
    c.addProduct(c.products.find(p => p.id === 1)!);
    c.selectPayment('UPI');
    c.completeBill();
    const req = http.expectOne(r => r.url.endsWith('/bills/checkout'));
    req.flush({ code: 'PRICE_CHANGED', message: 'Prices changed', details: { items: [{ productId: 1, name: 'Filter Coffee', price: 35 }] } },
      { status: 409, statusText: 'Conflict' });
    await settle(f);
    expect(c.subtotal).toBe(35);
    expect(c.errorMsg).toContain('current prices');
  });

  it('dashboard shows card and void figures without stock or staff sections', async () => {
    const { el } = await render(DashboardPage);
    const text = el.textContent || '';
    expect(text).toContain('Card Sales');
    expect(text).toContain('Voided Bills');
    expect(text).not.toContain('Stock');
    expect(text).not.toContain('Attendance');
  });
});
