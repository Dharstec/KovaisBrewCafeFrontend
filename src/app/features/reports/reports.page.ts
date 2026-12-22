import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import {
  AuditRow, CategoryRow, HourRow, ItemRow, ReportsApi, SalesReport, StaffRow, VoidRow
} from '../../core/api/reports.api';
import { BillApi } from '../../core/api/bill.api';
import { ProductApi } from '../../core/api/product.api';
import { apiErrorMessage } from '../../core/api/api-error';
import { ToastService } from '../../core/services/toast.service';
import { AuthApi } from '../../core/api/auth.api';
import { ShopApi } from '../../core/api/shop.api';
import { Bill, ORDER_TYPE_LABEL, OrderType } from '../../core/models/bill.model';
import { Category } from '../../core/models/product.model';
import { addDays, localDateStr, monthEnd, monthStart } from '../../core/utils/date';
import { CsvCell, downloadCsv } from '../../core/utils/csv';

export type ReportTab = 'sales' | 'items' | 'categories' | 'hourly' | 'staff' | 'voids' | 'audit' | 'bills';
type Preset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastMonth' | 'custom';

export interface ReportColumn {
  key: string;
  label: string;
  visible: boolean;
}

const AUDIT_LABEL: Record<string, string> = {
  CREATED: 'Held', UPDATED: 'Changed while held', COMPLETED: 'Completed', EDITED: 'Edited after completion',
  VOIDED: 'Voided', CANCELLED: 'Cancelled', PRINTED: 'Printed', REPRINTED: 'Reprinted',
};

/**
 * Reports for owners and managers: sales, item and category mix, busy hours,
 * staff, voids and the audit trail, plus the bill register. Every tab exports CSV.
 */
@Component({
  standalone: true,
  selector: 'app-reports-page',
  imports: [CommonModule, FormsModule],
  templateUrl: './reports.page.html',
  styleUrls: ['./reports.page.scss']
})
export class ReportsPage implements OnInit {

  private reports = inject(ReportsApi);
  private bills   = inject(BillApi);
  private products = inject(ProductApi);
  private toast   = inject(ToastService);
  private shop    = inject(ShopApi);
  private auth    = inject(AuthApi);
  private readonly cafeName = String(this.auth.getUser()?.cafe_name || '').trim();
  private readonly shopId = this.auth.getCurrentShopId();

  readonly tabs: { key: ReportTab; label: string }[] = [
    { key: 'sales',      label: 'Sales' },
    { key: 'items',      label: 'Items' },
    { key: 'categories', label: 'Categories' },
    { key: 'hourly',     label: 'Hourly' },
    { key: 'staff',      label: 'Staff' },
    { key: 'voids',      label: 'Voids & cancels' },
    { key: 'audit',      label: 'Audit trail' },
    { key: 'bills',      label: 'Bill register' },
  ];
  readonly presets: { key: Preset; label: string }[] = [
    { key: 'today', label: 'Today' },
    { key: 'yesterday', label: 'Yesterday' },
    { key: '7d', label: 'Last 7 days' },
    { key: '30d', label: 'Last 30 days' },
    { key: 'month', label: 'This month' },
    { key: 'lastMonth', label: 'Last month' },
  ];
  readonly orderTypeLabel = ORDER_TYPE_LABEL;
  readonly auditLabel = AUDIT_LABEL;
  readonly auditActions = Object.keys(AUDIT_LABEL);

  tab: ReportTab = 'sales';
  todayStr = localDateStr();
  start = this.todayStr;
  end = this.todayStr;
  preset: Preset = 'today';
  loading = false;
  error = '';
  shopName = this.cafeName || `Shop ${this.shopId}`;

  /** Which date range each tab last loaded, so switching tabs does not refetch. */
  private loadedKey: Partial<Record<ReportTab, string>> = {};

  /* ── data per tab ── */
  sales: SalesReport | null = null;
  items: ItemRow[] = [];
  itemsTotal = 0;
  itemSearch = '';
  itemCategory: number | null = null;
  categoryList: Category[] = [];
  categories: CategoryRow[] = [];
  categoriesTotal = 0;
  hourly: HourRow[] = [];
  staff: StaffRow[] = [];
  voids: VoidRow[] = [];
  audit: AuditRow[] = [];
  auditAction = '';
  auditBillId: number | null = null;

  /* ── bill register ── */
  billRows: Bill[] = [];
  billPage = 1;
  readonly billLimit = 50;
  billTotal = 0;
  billPages = 1;
  billSummary = { cash_total: 0, upi_total: 0, card_total: 0, grand_total: 0 };
  exporting = false;
  showColSelector = false;
  columns: ReportColumn[] = [
    { key: 'id',            label: 'Bill #',      visible: true  },
    { key: 'token_no',      label: 'Token',       visible: false },
    { key: 'created_at',    label: 'Date & time', visible: true  },
    { key: 'order_type',    label: 'Order',       visible: true  },
    { key: 'customer_name', label: 'Customer',    visible: true  },
    { key: 'items',         label: 'Items',       visible: true  },
    { key: 'subtotal',      label: 'Subtotal',    visible: true  },
    { key: 'coupon_code',   label: 'Coupon',      visible: false },
    { key: 'discount',      label: 'Discount',    visible: true  },
    { key: 'grand_total',   label: 'Total',       visible: true  },
    { key: 'payment_mode',  label: 'Payment',     visible: true  },
    { key: 'cash_amount',   label: 'Cash',        visible: false },
    { key: 'upi_amount',    label: 'UPI',         visible: false },
    { key: 'card_amount',   label: 'Card',        visible: false },
    { key: 'cashier',       label: 'Cashier',     visible: true  },
    { key: 'print_count',   label: 'Prints',      visible: false },
  ];

  ngOnInit() {
    // Several branches can use the same receipt heading. Identify the actual shop on reports.
    this.shop.current().subscribe({
      next: ({ data }) => {
        if (Number(data.id) !== this.shopId) return;
        const branch = data.name?.trim() || data.receipt_title?.trim();
        if (branch) this.shopName = this.cafeName && !branch.toLowerCase().startsWith(this.cafeName.toLowerCase())
          ? `${this.cafeName} · ${branch}` : branch;
      },
      error: () => {}
    });
    this.products.getAllCategories().subscribe({
      next: res => this.categoryList = res?.data || [],
      error: () => {}
    });
    this.load();
  }

  /* ══════════════ dates & tabs ══════════════ */
  applyPreset(p: Preset) {
    const t = localDateStr();
    this.todayStr = t;
    this.preset = p;
    switch (p) {
      case 'today':     this.start = t; this.end = t; break;
      case 'yesterday': this.start = addDays(t, -1); this.end = this.start; break;
      case '7d':        this.start = addDays(t, -6); this.end = t; break;
      case '30d':       this.start = addDays(t, -29); this.end = t; break;
      case 'month':     this.start = monthStart(t); this.end = t; break;
      case 'lastMonth': this.start = monthStart(t, -1); this.end = monthEnd(t, -1); break;
      default: return;
    }
    this.reloadAll();
  }

  onDateChange() {
    this.preset = 'custom';
  }

  applyDates() {
    if (!this.start || !this.end) { this.toast.warn('Pick both dates'); return; }
    if (this.start > this.end) { this.toast.warn('Check the dates', 'The start date is after the end date.'); return; }
    this.reloadAll();
  }

  private reloadAll() {
    this.loadedKey = {};
    this.billPage = 1;
    this.load();
  }

  setTab(t: ReportTab) {
    this.tab = t;
    this.showColSelector = false;
    this.load();
  }

  get tabLabel(): string {
    return this.tabs.find(t => t.key === this.tab)?.label || 'Report';
  }

  get rangeLabel(): string {
    return this.start === this.end ? this.start : `${this.start} to ${this.end}`;
  }

  private get key(): string {
    const extra = this.tab === 'items' ? `|${this.itemCategory ?? ''}`
      : this.tab === 'audit' ? `|${this.auditAction}|${this.auditBillId ?? ''}`
      : this.tab === 'bills' ? `|${this.billPage}` : '';
    return `${this.start}|${this.end}${extra}`;
  }

  /** Load the open tab, unless it already shows this range. */
  load(force = false) {
    if (!force && this.loadedKey[this.tab] === this.key) return;
    const tab = this.tab;
    const key = this.key;
    this.loading = true;
    this.error = '';

    const done = () => { this.loading = false; this.loadedKey[tab] = key; };
    const fail = (err: unknown) => {
      this.loading = false;
      this.error = apiErrorMessage(err, 'Could not load this report.');
    };

    switch (tab) {
      case 'sales':
        this.reports.sales(this.start, this.end).subscribe({ next: r => { this.sales = r; done(); }, error: fail });
        break;
      case 'items':
        this.reports.items(this.start, this.end, this.itemCategory).subscribe({
          next: r => { this.items = r.data || []; this.itemsTotal = r.total || 0; done(); }, error: fail });
        break;
      case 'categories':
        this.reports.categories(this.start, this.end).subscribe({
          next: r => { this.categories = r.data || []; this.categoriesTotal = r.total || 0; done(); }, error: fail });
        break;
      case 'hourly':
        this.reports.hourly(this.start, this.end).subscribe({ next: r => { this.hourly = r.data || []; done(); }, error: fail });
        break;
      case 'staff':
        this.reports.staff(this.start, this.end).subscribe({ next: r => { this.staff = r.data || []; done(); }, error: fail });
        break;
      case 'voids':
        this.reports.voids(this.start, this.end).subscribe({ next: r => { this.voids = r.data || []; done(); }, error: fail });
        break;
      case 'audit':
        this.reports.audit(this.start, this.end, this.auditAction || null, this.auditBillId || null).subscribe({
          next: r => { this.audit = r.data || []; done(); }, error: fail });
        break;
      case 'bills':
        this.bills.completed({
          start_date: this.start, end_date: this.end, status: 'COMPLETED', page: this.billPage, limit: this.billLimit
        }).subscribe({
          next: r => {
            this.billRows = r.data || [];
            this.billTotal = r.total || 0;
            this.billPages = Math.max(1, r.totalPages || 1);
            this.billSummary = {
              cash_total: r.summary?.cash_total || 0, upi_total: r.summary?.upi_total || 0,
              card_total: r.summary?.card_total || 0, grand_total: r.summary?.grand_total || 0,
            };
            done();
          },
          error: fail
        });
        break;
    }
  }

  /* ══════════════ derived views ══════════════ */
  get filteredItems(): ItemRow[] {
    const q = this.itemSearch.trim().toLowerCase();
    return q ? this.items.filter(i => i.name.toLowerCase().includes(q) || (i.category || '').toLowerCase().includes(q)) : this.items;
  }

  get itemsQty(): number { return this.filteredItems.reduce((s, i) => s + Number(i.qty || 0), 0); }
  get itemsAmount(): number { return this.filteredItems.reduce((s, i) => s + Number(i.amount || 0), 0); }

  get dailyMax(): number { return Math.max(1, ...(this.sales?.daily || []).map(d => d.net)); }
  /** Opening hours only: the 24-hour list without the empty hours before and after. */
  get hourlyRows(): HourRow[] {
    const first = this.hourly.findIndex(h => h.bills > 0);
    if (first < 0) return [];
    let last = this.hourly.length - 1;
    while (last > first && !this.hourly[last].bills) last--;
    return this.hourly.slice(first, last + 1);
  }
  get hourMax(): number { return Math.max(1, ...this.hourly.map(h => h.net)); }
  get busiestHour(): HourRow | null {
    return this.hourly.reduce<HourRow | null>((best, h) => (h.net > 0 && (!best || h.net > best.net) ? h : best), null);
  }

  get dailyTotals() {
    const d = this.sales?.daily || [];
    const sum = (k: 'bills' | 'gross' | 'discounts' | 'net' | 'cash' | 'upi' | 'card') => d.reduce((s, r) => s + Number(r[k] || 0), 0);
    return { bills: sum('bills'), gross: sum('gross'), discounts: sum('discounts'), net: sum('net'), cash: sum('cash'), upi: sum('upi'), card: sum('card') };
  }

  get staffTotals() {
    const sum = (k: keyof StaffRow) => this.staff.reduce((s, r) => s + Number(r[k] || 0), 0);
    return { bills: sum('bills'), net: sum('net'), discounts: sum('discounts'), cash: sum('cash'), voids: sum('voids'), void_amount: sum('void_amount'), cancels: sum('cancels') };
  }

  get voidTotal(): number {
    return this.voids.filter(v => v.status === 'VOID').reduce((s, v) => s + Number(v.grand_total || 0), 0);
  }

  hourLabel(h: number): string {
    const f = (x: number) => {
      const hr = ((x % 24) + 24) % 24;
      const suffix = hr < 12 ? 'am' : 'pm';
      const n = hr % 12 === 0 ? 12 : hr % 12;
      return `${n} ${suffix}`;
    };
    return `${f(h)} – ${f(h + 1)}`;
  }

  orderLabel(t: string | null | undefined): string {
    return (t && this.orderTypeLabel[t as OrderType]) || t || '—';
  }

  auditSummary(a: AuditRow): string {
    const d = a.details || {};
    const money = (v: unknown) => (v === null || v === undefined || v === '' ? '' : `₹${Number(v).toFixed(2).replace(/\.00$/, '')}`);
    switch (a.action) {
      case 'EDITED':    return d.before && d.after ? `${money(d.before.grand_total)} → ${money(d.after.grand_total)}` : '';
      case 'UPDATED':   return d.before && d.after ? `${money(d.before.subtotal)} → ${money(d.after.subtotal)}` : '';
      case 'COMPLETED': return [money(d.total), d.payment?.payment_mode, d.coupon ? `coupon ${d.coupon}` : ''].filter(Boolean).join(' · ');
      case 'VOIDED':    return money(d.bill?.grand_total);
      case 'CANCELLED': return money(d.subtotal);
      case 'CREATED':   return money(d.subtotal);
      case 'PRINTED':
      case 'REPRINTED': return d.print_count ? `copy ${d.print_count}` : '';
      default:          return '';
    }
  }

  /* ══════════════ bill register ══════════════ */
  get visibleColumns() { return this.columns.filter(c => c.visible); }
  get allSelected() { return this.columns.every(c => c.visible); }
  toggleAll(checked: boolean) { this.columns.forEach(c => c.visible = checked); }

  billPrev() { if (this.billPage > 1) { this.billPage--; this.load(); } }
  billNext() { if (this.billPage < this.billPages) { this.billPage++; this.load(); } }

  itemsSummary(b: Bill): string {
    return b.items?.length ? b.items.map(i => `${i.name} ×${i.qty}`).join(', ') : '—';
  }

  billSubtotal(b: Bill): number {
    if (b.subtotal !== null && b.subtotal !== undefined) return Number(b.subtotal);
    return (b.items || []).reduce((s, i) => s + Number(i.price) * Number(i.qty), 0);
  }

  /** Raw value of a register column: numbers stay numbers for the CSV. */
  cellRaw(b: Bill, key: string): CsvCell {
    switch (key) {
      case 'id':            return b.id;
      case 'token_no':      return b.token_no ?? '';
      case 'created_at':    return this.formatDate(b.created_at);
      case 'order_type':    return this.orderLabel(b.order_type);
      case 'customer_name': return b.customer_name || '';
      case 'items':         return this.itemsSummary(b);
      case 'subtotal':      return this.billSubtotal(b);
      case 'coupon_code':   return b.coupon_code || '';
      case 'discount':      return Number(b.discount_amount || 0);
      case 'grand_total':   return Number(b.grand_total || 0);
      case 'payment_mode':  return b.payment_mode || '';
      case 'cash_amount':   return this.paid(b, 'CASH');
      case 'upi_amount':    return this.paid(b, 'UPI');
      case 'card_amount':   return this.paid(b, 'CARD');
      case 'cashier':       return b.completed_by_name || b.created_by_name || '';
      case 'print_count':   return b.print_count ?? 0;
      default:              return '';
    }
  }

  /** What a bill paid in one mode (single-mode bills have no split amounts). */
  paid(b: Bill, mode: 'CASH' | 'UPI' | 'CARD'): number {
    if (b.payment_mode === mode) return Number(b.grand_total || 0);
    if (b.payment_mode !== 'SPLIT') return 0;
    const v = mode === 'CASH' ? b.cash_amount : mode === 'UPI' ? b.upi_amount : b.card_amount;
    return Number(v || 0);
  }

  isMoneyColumn(key: string): boolean {
    return ['subtotal', 'discount', 'grand_total', 'cash_amount', 'upi_amount', 'card_amount'].includes(key);
  }

  formatDate(val: string): string {
    if (!val) return '';
    return new Date(val).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true
    });
  }

  /* ══════════════ export & print ══════════════ */
  async exportCsv() {
    const range = this.start === this.end ? this.start : `${this.start}_to_${this.end}`;
    const slug = this.shopName.normalize().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
    const prefix = Array.from(slug).slice(0, 48).join('') || `shop-${this.shopId}`;
    const file = (name: string) => `${prefix}-${name}-${range}.csv`;

    switch (this.tab) {
      case 'sales': {
        const s = this.sales;
        if (!s) return this.nothing();
        downloadCsv(file('daily-sales'),
          ['Date', 'Bills', 'Gross', 'Discounts', 'Net', 'Cash', 'UPI', 'Card'],
          s.daily.map(d => [d.day, d.bills, d.gross, d.discounts, d.net, d.cash, d.upi, d.card]));
        break;
      }
      case 'items':
        if (!this.filteredItems.length) return this.nothing();
        downloadCsv(file('items'), ['Item', 'Category', 'Qty', 'Bills', 'Amount', 'Share %'],
          this.filteredItems.map(i => [i.name, i.category, i.qty, i.bills, i.amount, i.share]));
        break;
      case 'categories':
        if (!this.categories.length) return this.nothing();
        downloadCsv(file('categories'), ['Category', 'Items', 'Qty', 'Bills', 'Amount', 'Share %'],
          this.categories.map(c => [c.category, c.items, c.qty, c.bills, c.amount, c.share]));
        break;
      case 'hourly':
        if (!this.hourlyRows.length) return this.nothing();
        downloadCsv(file('hourly'), ['Hour', 'Bills', 'Net'], this.hourlyRows.map(h => [this.hourLabel(h.hour), h.bills, h.net]));
        break;
      case 'staff':
        if (!this.staff.length) return this.nothing();
        downloadCsv(file('staff'), ['Staff', 'Bills', 'Net sales', 'Avg bill', 'Discounts', 'Cash taken', 'Voids', 'Void amount', 'Cancels'],
          this.staff.map(r => [r.user_name, r.bills, r.net, r.avg_bill, r.discounts, r.cash, r.voids, r.void_amount, r.cancels]));
        break;
      case 'voids':
        if (!this.voids.length) return this.nothing();
        downloadCsv(file('voids'), ['Bill #', 'Token', 'Status', 'Billed at', 'Amount', 'Payment', 'Billed by', 'Voided/cancelled by', 'When', 'Reason'],
          this.voids.map(v => [v.id, v.token_no ?? '', v.status, this.formatDate(v.created_at), v.grand_total, v.payment_mode || '',
            v.completed_by_name || v.created_by_name || '', v.cancelled_by_name || '', v.cancelled_at ? this.formatDate(v.cancelled_at) : '', v.cancel_reason || '']));
        break;
      case 'audit':
        if (!this.audit.length) return this.nothing();
        downloadCsv(file('audit'), ['When', 'Bill #', 'Action', 'By', 'Reason', 'Details'],
          this.audit.map(a => [this.formatDate(a.created_at), a.bill_id ?? '', this.auditLabel[a.action] || a.action, a.user_name || '', a.reason || '', this.auditSummary(a)]));
        break;
      case 'bills':
        await this.exportAllBills(file('bills'));
        break;
    }
  }

  /** The register CSV has every bill in the range, not just the page on screen. */
  private async exportAllBills(filename: string) {
    if (this.exporting) return;
    if (!this.billTotal) return this.nothing();
    this.exporting = true;
    try {
      const all: Bill[] = [];
      const limit = 200;
      for (let page = 1; page <= 100; page++) {
        const res = await firstValueFrom(this.bills.completed({
          start_date: this.start, end_date: this.end, status: 'COMPLETED', page, limit
        }));
        all.push(...(res.data || []));
        if (page >= (res.totalPages || 1)) break;
      }
      const cols = this.visibleColumns;
      downloadCsv(filename, cols.map(c => c.label), all.map(b => cols.map(c => this.cellRaw(b, c.key))));
      this.toast.success('CSV saved', `${all.length} bills`);
    } catch (e) {
      this.toast.error('Export failed', apiErrorMessage(e));
    } finally {
      this.exporting = false;
    }
  }

  private nothing() {
    this.toast.warn('Nothing to export', 'This report is empty for the dates chosen.');
  }

  print() {
    if (typeof window !== 'undefined') window.print();
  }
}
