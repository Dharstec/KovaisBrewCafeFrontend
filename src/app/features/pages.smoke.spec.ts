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

/** What the server sends to managers (money) or to the counter (counts only). */
let overviewMoney = true;
function overview(date: string | null) {
  const day = date || '2026-12-20';
  const isToday = day === '2026-12-20';
  const hourly = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    bills: h === 9 || h === 11 ? 1 : 0, net: h === 9 ? 200 : h === 11 ? 180 : 0,
    prev_bills: h === 10 ? 2 : 0, prev_net: h === 10 ? 300 : 0,
  }));
  const week = ['14', '15', '16', '17', '18', '19', '20'].map((d, i) => ({ day: `2026-12-${d}`, bills: i + 1, net: (i + 1) * 100 }));
  const body: any = {
    date: day, today: '2026-12-20', is_today: isToday, as_of: isToday ? '14:30' : null, compare_date: '2026-12-19', money: overviewMoney,
    sales: { bills: 2, items: 5, takeaway_bills: 1, dine_in_bills: 1, net: 380, avg_bill: 190, gross: 400, discounts: 20,
             cash: 300, upi: 80, card: 0, takeaway_amount: 180, dine_in_amount: 200, voids: 1, void_amount: 180 },
    previous: { bills: 2, items: 4, takeaway_bills: 0, dine_in_bills: 2, net: 300, avg_bill: 150, gross: 300, discounts: 0,
                cash: 300, upi: 0, card: 0, takeaway_amount: 0, dine_in_amount: 300, voids: 0, void_amount: 0 },
    hourly,
    top_items: [{ name: 'Filter Coffee', qty: 4, amount: 300 }, { name: 'Cappuccino', qty: 1, amount: 120 }],
    week: { days: week, total: 2800, bills: 28, previous_total: 2000, previous_bills: 20 },
    recent_bills: [
      { id: 101, token_no: 7, time: '11:05', order_type: 'TAKEAWAY', payment_mode: 'SPLIT', grand_total: 180, customer_name: 'Ravi', staff: 'Priya', items: 2 },
      { id: 100, token_no: 6, time: '09:15', order_type: 'DINE_IN', payment_mode: 'CASH', grand_total: 200, customer_name: null, staff: 'Priya', items: 3 },
    ],
    expenses: { total: 50, cash: 50, count: 1, rows: [{ id: 1, reason: 'Milk', amount: 50, payment_mode: 'CASH', time: '08:00' }] },
    alerts: { pending_bills: 1, oldest_pending: '09:12', sold_out: 1, sold_out_names: ['Cold Coffee'], unclosed_day: isToday ? '2026-12-19' : null },
  };
  if (!overviewMoney) {
    const counts = (t: any) => ({ bills: t.bills, items: t.items, takeaway_bills: t.takeaway_bills, dine_in_bills: t.dine_in_bills });
    body.sales = counts(body.sales);
    body.previous = counts(body.previous);
    body.hourly = hourly.map(h => ({ hour: h.hour, bills: h.bills, prev_bills: h.prev_bills }));
    body.top_items = body.top_items.map((i: any) => ({ name: i.name, qty: i.qty }));
    body.week = { days: week.map(d => ({ day: d.day, bills: d.bills })), bills: 28, previous_bills: 20 };
    body.recent_bills = body.recent_bills.map(({ grand_total, ...rest }: any) => rest);
    delete body.expenses;
  }
  return body;
}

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
  if (url === '/dashboard/overview') return overview(req.request.params.get('date'));
  throw new Error(`No mock answer for ${method} ${url}`);
}

describe('Pages render with realistic data', () => {
  let http: HttpTestingController;
  const saved: Record<string, string | null> = {};

  beforeEach(() => {
    for (const k of ['user', 'token', 'shop_id', 'kb_printer_settings_v1', 'kb_receipt_shop_v1', 'kb_menu_layout']) saved[k] = localStorage.getItem(k);
    localStorage.setItem('user', JSON.stringify({ user_id: 1, user_name: 'Admin', role_type: 'Admin', shop_id: null, menu: { side_menu: { Billing: true, Material: true } } }));
    localStorage.removeItem('kb_menu_layout');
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

  it('prints and exports the café and branch even when receipt titles are shared', async () => {
    localStorage.setItem('user', JSON.stringify({ role_type: 'Admin', cafe_name: 'River Café', shop_id: 1 }));
    const f = TestBed.createComponent(ReportsPage);
    f.detectChanges();
    http.expectOne(req => req.url.endsWith('/shops/current')).flush({
      status: 'success', data: { ...SHOP, name: 'West / Market', receipt_title: 'Shared heading' }
    });
    await settle(f);
    expect(f.nativeElement.querySelector('.rpt-print-head h2').textContent).toContain('River Café · West / Market');
    let filename = '';
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function(this: HTMLAnchorElement) {
      filename = this.download;
    });
    await f.componentInstance.exportCsv();
    expect(filename).toBe(`river-café-west-market-daily-sales-${f.componentInstance.todayStr}.csv`);
  });

  it('outlet admins can set up the device but cannot edit the outlet profile', async () => {
    localStorage.setItem('user', JSON.stringify({ role_type: 'Admin', shop_id: 1 }));
    const { f, el, c } = await render(SettingsPage);
    f.ngZone!.run(() => c.setTab('receipt'));
    await settle(f);
    expect(c.tab).toBe('printer');
    expect(el.textContent).not.toContain('Receipt details');
    expect(el.textContent).toContain('How this device prints');
  });

  it('Super Admin settings show printer, receipt and password tabs', async () => {
    localStorage.setItem('user', JSON.stringify({ role_type: 'Admin', is_super_admin: true, shop_id: null }));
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

  it('shows the receipt switch without the configured printer name on either cashier page', async () => {
    localStorage.setItem('kb_printer_settings_v1', JSON.stringify({
      method: 'bridge', paper: 58, target: { type: 'system', name: 'POS-58-Series' }
    }));
    const { f, el, c } = await render(BillingPage);
    expect(c.printAfter).toBeTrue();
    expect(el.textContent).not.toMatch(/POS-58-Series|AT POS|58 mm|USB/);
    el.querySelector<HTMLInputElement>('input[role="switch"]')!.click();
    f.detectChanges();
    expect(c.printAfter).toBeFalse();
    expect(el.querySelector('.complete')!.textContent).toContain('Complete Bill');
    const completed = await render(CompletedPage);
    expect(completed.el.textContent).not.toMatch(/POS-58-Series|AT POS|58 mm|USB/);
    expect(completed.el.querySelector('.btn-print')).not.toBeNull();
  });

  it('keeps USB setup off the sales screens on a Windows browser', async () => {
    spyOnProperty(navigator, 'userAgent', 'get').and.returnValue('Windows NT 10.0');
    localStorage.setItem('kb_printer_settings_v1', JSON.stringify({ method: 'browser', paper: 58 }));
    const { el, c } = await render(BillingPage);
    expect(c.receiptPrint.offerUsbSetup).toBeTrue();
    expect(el.querySelector('app-pos58-setup')).toBeNull();
    expect((await render(CompletedPage)).el.querySelector('app-pos58-setup')).toBeNull();
    expect((await render(SettingsPage)).el.querySelector('app-pos58-setup')).not.toBeNull();
  });

  it('remembers compact view on the till and shows artwork only in the grid', async () => {
    localStorage.setItem('kb_menu_layout', 'list');
    const { el, f, c } = await render(BillingPage);
    expect(c.listView).toBeTrue();
    expect(el.querySelector('.prod-img')).toBeNull();
    el.querySelector<HTMLButtonElement>('.view-switch')!.click();
    f.detectChanges();
    expect(localStorage.getItem('kb_menu_layout')).toBe('grid');
    expect(el.querySelector('.illustration')?.getAttribute('src')).toContain('filter.svg');
  });

  it('keeps a loaded product photo, long name, price and add button inside the tile above the next row', async () => {
    const { f, el, c } = await render(BillingPage);
    const grid = el.querySelector<HTMLElement>('.products-grid')!;
    grid.style.width = '360px';
    grid.style.flex = '0 0 210px';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="400"><rect width="320" height="400"/></svg>';
    const coffee = c.products[0];
    c.products = [
      { ...coffee, id: 10, name: 'Triple Chocolate Brownie', image_url: 'data:image/svg+xml,' + encodeURIComponent(svg), shortcut_key: null },
      ...Array.from({ length: 6 }, (_, i) => ({ ...coffee, id: 11 + i })),
    ];
    f.detectChanges();

    const image = grid.querySelector<HTMLImageElement>('img.prod-img, .prod-img img')!;
    image.loading = 'eager';
    await image.decode();
    const tile = image.closest<HTMLElement>('.prod-card')!;
    const bounds = tile.getBoundingClientRect();
    const nextRow = Array.from(grid.querySelectorAll('.prod-card'), card => card.getBoundingClientRect())
      .find(rect => rect.top > bounds.top);
    expect(nextRow).withContext('mixed menu should span multiple rows').toBeDefined();
    expect(bounds.bottom).toBeLessThanOrEqual(nextRow!.top);
    for (const selector of ['.prod-img', '.prod-name', '.prod-price', '.prod-add']) {
      const box = tile.querySelector(selector)!.getBoundingClientRect();
      expect(box.width).withContext(selector).toBeGreaterThan(0);
      expect(box.height).withContext(selector).toBeGreaterThan(0);
      expect(box.left).withContext(selector).toBeGreaterThanOrEqual(bounds.left);
      expect(box.right).withContext(selector).toBeLessThanOrEqual(bounds.right);
      expect(box.top).withContext(selector).toBeGreaterThanOrEqual(bounds.top);
      expect(box.bottom).withContext(selector).toBeLessThanOrEqual(bounds.bottom);
    }
  });

  it('keeps payment accessible for long orders and preserves the cash amount on repeat taps', async () => {
    const { f, el, c } = await render(BillingPage);
    c.showCart = true;
    for (let i = 0; i < 15; i++) c.addProduct({ ...c.products[0], id: 100 + i });
    f.detectChanges();
    const body = el.querySelector<HTMLElement>('.order-body')!;
    body.style.maxHeight = '130px';
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    const options = el.querySelector<HTMLElement>('.pay-options')!;
    expect(body.contains(options)).toBeFalse();
    const complete = el.querySelector<HTMLButtonElement>('.action-btn.complete')!;
    expect(complete.disabled).toBeTrue();
    const cash = options.querySelector<HTMLButtonElement>('.pay-btn')!;
    cash.click();
    c.cashTendered = 500;
    cash.click();
    f.detectChanges();
    expect(c.changeDue).toBe(50);
    expect(complete.disabled).toBeFalse();
    c.selectPayment('UPI');
    expect(c.cashTendered).toBeNull();
  });

  it('keeps the menu open for repeat taps, counts quantities and opens the cart for custom prices', async () => {
    const { f, c } = await render(BillingPage);
    const tile = f.nativeElement.querySelector('.prod-card') as HTMLButtonElement;
    tile.click();
    tile.click();
    f.detectChanges();
    expect(c.showCart).toBeFalse();
    expect(c.cart.length).toBe(1);
    expect(c.itemCount).toBe(2);
    expect(tile.querySelector('.qty-badge')?.textContent).toBe('2');
    expect(f.nativeElement.querySelector('.mob-total').textContent).toContain('60.00');
    c.addProduct({ ...c.products[0], id: 4, name: 'Custom', is_manual_price: true, price: 0 });
    f.detectChanges();
    expect(c.showCart).toBeTrue();
    expect(c.itemCount).toBe(3);
    expect(f.nativeElement.querySelector('#line-price-4')).toBeTruthy();
    c.clearBill();
    expect(c.itemCount).toBe(0);
    expect(c.showCart).toBeFalse();
  });

  it('ignores a late add-on response after dismissing the selection', async () => {
    const { c, f, el } = await render(BillingPage);
    const item = c.products.find(p => p.has_addons)!;
    c.addProduct(item);
    f.detectChanges();
    const pending = http.expectOne(r => r.url.endsWith('/products/' + item.id + '/addons'));
    expect(el.querySelector('dialog')).not.toBeNull();
    c.closeAddonModal();
    pending.error(new ProgressEvent('error'));
    await settle(f);
    expect(c.itemCount).toBe(0);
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

  it('dashboard shows today against yesterday by the same time, and what needs attention', async () => {
    const { el, c } = await render(DashboardPage);
    const text = el.textContent || '';
    expect(text).toContain('Net sales');
    expect(text).toContain('₹380');
    expect(text).toContain('27%');                             // 380 against 300
    expect(text).toContain('Yesterday by 2:30 pm: ₹300');
    expect(text).toContain('Sat 19 Dec is not closed');
    expect(text).toContain('1 bill on hold');
    expect(text).toContain('oldest from 9:12 am');
    expect(text).toContain('1 item sold out');
    expect(text).toContain('Cold Coffee');
    expect(text).toContain('1 bill voided');
    expect(text).toContain('Sales after expenses');
    expect(text).toContain('₹330');                            // 380 − 50
    expect(c.pay.map(p => p.key)).toEqual(['UPI', 'CASH', 'CARD']);
    expect(c.peak?.hour).toBe(9);
    expect(c.hourRows.find(r => r.hour === 15)?.value).toBeNull();   // later today: no bar yet
    expect(text).not.toContain('Stock');
    expect(text).not.toContain('Attendance');
  });

  it('dashboard for the counter shows counts and no money', async () => {
    overviewMoney = false;
    try {
      const { el } = await render(DashboardPage);
      const text = el.textContent || '';
      expect(text).toContain('Bills by hour');
      expect(text).toContain('Dine-in bills');
      expect(text).toContain('Filter Coffee');
      expect(text).toContain('1 bill on hold');
      expect(text).not.toContain('₹');
      expect(text).not.toContain('Payments');
      expect(text).not.toContain('Expenses');
      expect(text).not.toContain('voided');
    } finally {
      overviewMoney = true;
    }
  });

  it('dashboard opens yesterday, then a day picked in the week chart', async () => {
    const { f, el, c } = await render(DashboardPage);
    const yesterday = Array.from(el.querySelectorAll<HTMLButtonElement>('.db-seg button')).find(b => b.textContent?.includes('Yesterday'))!;
    yesterday.click();
    const req = http.expectOne(r => r.url.endsWith('/dashboard/overview'));
    expect(req.request.params.get('date')).toBe('2026-12-19');
    req.flush(answer(req) as any);
    await settle(f);
    expect(c.date).toBe('2026-12-19');
    expect(el.textContent).toContain('Saturday, 19 Dec 2026');
    expect(el.textContent).not.toContain('Live');
    expect(c.weekRows.find(r => r.selected)?.day).toBe('2026-12-19');

    c.onWeekClick({ active: [{ index: 6 } as any] });          // the last bar is today
    const back = http.expectOne(r => r.url.endsWith('/dashboard/overview'));
    expect(back.request.params.has('date')).toBeFalse();
    back.flush(answer(back) as any);
    await settle(f);
    expect(c.date).toBeNull();
    expect(el.textContent).toContain('Live');
  });
});
