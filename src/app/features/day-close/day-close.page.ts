import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { DayCloseApi, DayClosing, DayView } from '../../core/api/day-close.api';
import { AuthApi } from '../../core/api/auth.api';
import { apiErrorCode, apiErrorMessage } from '../../core/api/api-error';
import { ToastService } from '../../core/services/toast.service';
import { ReceiptPrintService } from '../../core/services/receipt-print.service';
import { PrintDoc, PrintDocRow } from '../../core/services/printer.service';
import { ORDER_TYPE_LABEL, OrderType } from '../../core/models/bill.model';
import { addDays, localDateStr } from '../../core/utils/date';

/** Notes and coins in an Indian cash drawer, largest first. */
const DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5, 2, 1];

const rupees = (v: number | null | undefined) =>
  '₹' + Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Day close (Z report): count the drawer, compare it with what the system
 * expects (opening + cash sales − cash expenses), note any difference,
 * and print the day's summary.
 */
@Component({
  standalone: true,
  selector: 'app-day-close-page',
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './day-close.page.html',
  styleUrls: ['./day-close.page.scss']
})
export class DayClosePage implements OnInit {

  private api   = inject(DayCloseApi);
  private auth  = inject(AuthApi);
  private toast = inject(ToastService);
  readonly receiptPrint = inject(ReceiptPrintService);

  readonly isManager = this.auth.isManagerOrAdmin();
  readonly orderTypeLabel = ORDER_TYPE_LABEL;
  readonly denominations = DENOMINATIONS;

  todayStr = localDateStr();
  date = this.todayStr;
  view: DayView | null = null;
  loading = false;
  loadError = '';

  /* ── cash count form ── */
  openingCash: number | null = 0;
  countedCash: number | null = null;
  notes = '';
  saving = false;
  saveError = '';

  /* ── note counter ── */
  showCounter = false;
  counts: Record<number, number | null> = {};

  /* ── history ── */
  history: DayClosing[] = [];
  historyLoading = false;

  printing = false;

  ngOnInit() {
    this.load();
    this.loadHistory();
  }

  /* ══════════════ loading ══════════════ */
  load() {
    this.loading = true;
    this.loadError = '';
    this.api.get(this.date).subscribe({
      next: v => {
        this.loading = false;
        this.view = v;
        this.saveError = '';
        const c = v.closing;
        if (c) {
          this.openingCash = c.opening_cash;
          this.countedCash = c.counted_cash;
          this.notes = c.notes || '';
        } else {
          // Start from what was counted at the last close (the float left in the drawer).
          this.openingCash = v.previous_close?.counted_cash ?? 0;
          this.countedCash = null;
          this.notes = '';
        }
        this.counts = {};
      },
      error: err => {
        this.loading = false;
        this.view = null;
        this.loadError = apiErrorMessage(err, 'Could not load the day.');
      }
    });
  }

  loadHistory() {
    this.historyLoading = true;
    this.api.history(addDays(this.todayStr, -60), this.todayStr).subscribe({
      next: res => { this.history = res.data || []; this.historyLoading = false; },
      error: () => { this.historyLoading = false; }
    });
  }

  onDateChange() {
    if (!this.date) return;
    if (this.date > this.todayStr) this.date = this.todayStr;
    this.load();
  }

  shiftDay(n: number) {
    const d = addDays(this.date, n);
    if (d > this.todayStr) return;
    this.date = d;
    this.load();
  }

  openDay(c: DayClosing) {
    this.date = c.business_date;
    this.load();
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ══════════════ cash math (live, before saving) ══════════════ */
  get isClosed(): boolean { return !!this.view?.closing; }
  get isToday(): boolean { return this.date === this.todayStr; }

  get expectedCash(): number {
    const c = this.view?.cash;
    if (!c) return 0;
    return round2((Number(this.openingCash) || 0) + c.cash_sales - c.cash_expenses);
  }

  get variance(): number | null {
    if (this.countedCash === null || this.countedCash === undefined || String(this.countedCash) === '') return null;
    return round2(Number(this.countedCash) - this.expectedCash);
  }

  get varianceLabel(): string {
    const v = this.variance;
    if (v === null) return 'Count the drawer';
    if (Math.abs(v) < 0.005) return 'Matches exactly';
    return v < 0 ? `Short by ${rupees(-v)}` : `Extra ${rupees(v)}`;
  }

  get counterTotal(): number {
    return this.denominations.reduce((s, d) => s + d * (Number(this.counts[d]) || 0), 0);
  }

  useCounterTotal() {
    this.countedCash = this.counterTotal;
    this.showCounter = false;
  }

  /* ══════════════ close ══════════════ */
  get canSubmit(): boolean {
    return !!this.view?.can_close && !this.saving && this.variance !== null && (Number(this.openingCash) || 0) >= 0;
  }

  closeDay() {
    const v = this.view;
    if (!v || !this.canSubmit) return;
    if (Number(this.countedCash) < 0) { this.saveError = 'Counted cash cannot be negative.'; return; }
    const variance = this.variance ?? 0;
    if (Math.abs(variance) >= 1 && !this.notes.trim()) {
      this.saveError = 'The drawer does not match. Write a note saying why (e.g. change given from own pocket).';
      return;
    }
    this.saving = true;
    this.saveError = '';
    this.api.close({
      date: this.date,
      opening_cash: Number(this.openingCash) || 0,
      counted_cash: Number(this.countedCash),
      notes: this.notes.trim() || undefined,
    }).subscribe({
      next: res => {
        this.saving = false;
        this.toast.success(res.message || 'Day closed', `${this.date} · ${this.varianceLabel}`);
        this.load();
        this.loadHistory();
        if (this.receiptPrint.autoPrint) {
          // Print the closed figures exactly as saved.
          const closedView: DayView = {
            ...v, report: res.report, cash: res.cash, closing: res.closing, can_close: v.can_close
          };
          void this.printZ(closedView);
        }
      },
      error: err => {
        this.saving = false;
        this.saveError = apiErrorCode(err) === 'ALREADY_CLOSED'
          ? apiErrorMessage(err)
          : apiErrorMessage(err, 'Could not close the day.');
        if (apiErrorCode(err) === 'ALREADY_CLOSED') this.load();
      }
    });
  }

  /* ══════════════ Z report print ══════════════ */
  async printZ(v: DayView | null = this.view) {
    if (!v || this.printing) return;
    if (!this.receiptPrint.enabled) {
      this.toast.warn('Printing is off on this device', 'Turn it on under Settings → Printer.');
      return;
    }
    this.printing = true;
    try {
      await this.receiptPrint.printDoc(this.buildZ(v));
    } catch (e) {
      this.toast.error('Print failed', apiErrorMessage(e, 'Could not print the report.'));
    } finally {
      this.printing = false;
    }
  }

  private buildZ(v: DayView): PrintDoc {
    const r = v.report;
    const c = v.cash;
    const closed = !!v.closing;
    const time = (iso: string | null | undefined) =>
      iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : '';
    const dateLabel = new Date(v.date + 'T00:00:00').toLocaleDateString('en-IN', {
      weekday: 'short', day: '2-digit', month: 'short', year: 'numeric'
    });

    const sales: PrintDocRow[] = [
      { label: 'Bills', value: String(r.bills) },
    ];
    if (r.first_bill && r.last_bill) sales.push({ label: 'Bill numbers', value: `#${r.first_bill} - #${r.last_bill}` });
    if (r.first_at && r.last_at) sales.push({ label: 'First - last', value: `${time(r.first_at)} - ${time(r.last_at)}` });
    sales.push(
      { label: 'Gross sales', value: rupees(r.gross) },
      { label: 'Discounts', value: '-' + rupees(r.discounts) },
      { label: 'NET SALES', value: rupees(r.net), strong: true },
      { label: 'Average bill', value: rupees(r.avg_bill) },
    );

    const orderRows: PrintDocRow[] = (r.by_order_type || []).map(o => ({
      label: `${this.orderLabel(o.order_type)} (${o.bills})`,
      value: rupees(o.amount),
    }));

    const cashRows: PrintDocRow[] = [
      { label: 'Opening cash', value: rupees(c.opening_cash) },
      { label: '+ Cash sales', value: rupees(c.cash_sales) },
      { label: '- Cash expenses', value: rupees(c.cash_expenses) },
      { label: 'EXPECTED IN DRAWER', value: rupees(c.expected_cash), strong: true },
    ];
    if (c.counted_cash !== null && c.counted_cash !== undefined) {
      cashRows.push(
        { label: 'Counted', value: rupees(c.counted_cash) },
        { label: 'DIFFERENCE', value: (Number(c.variance) > 0 ? '+' : '') + rupees(c.variance).replace('₹-', '-₹'), strong: true },
      );
    }

    const doc: PrintDoc = {
      title: closed ? 'Z REPORT' : 'X REPORT',
      subtitle: closed ? `Day close · ${dateLabel}` : `${dateLabel} · day not closed yet`,
      sections: [
        { title: 'Sales', rows: sales },
        { title: 'Payments', rows: [
          { label: 'Cash', value: rupees(r.cash) },
          { label: 'UPI', value: rupees(r.upi) },
          { label: 'Card', value: rupees(r.card) },
        ] },
      ],
      footer: [],
    };
    if (orderRows.length) doc.sections.push({ title: 'Order type', rows: orderRows });
    doc.sections.push({ title: 'Voids & open bills', rows: [
      { label: `Voided (${r.void_count})`, value: rupees(r.void_amount) },
      { label: 'Cancelled', value: String(r.cancelled_count) },
      { label: 'Still held (open)', value: String(r.pending_count) },
      { label: `Coupon bills`, value: String(r.coupon_bills) },
    ] });
    doc.sections.push({ title: 'Cash drawer', rows: cashRows });
    if (r.expenses?.recorded) {
      doc.sections.push({ title: 'Expenses', rows: [
        { label: 'Recorded (all modes)', value: rupees(r.expenses.recorded) },
        { label: 'Paid from drawer', value: rupees(r.expenses.cash_paid) },
      ] });
    }
    const top = (r.top_items || []).slice(0, 8);
    if (top.length) {
      doc.sections.push({ title: 'Top items', rows: top.map(i => ({ label: `${i.name} x${i.qty}`, value: rupees(i.amount) })) });
    }

    const printedAt = new Date().toLocaleString('en-IN', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true
    });
    const who: string = this.auth.getUser()?.user_name || '';
    if (v.closing) {
      doc.footer!.push(`Closed by ${v.closing.closed_by_name || '-'} at ${time(v.closing.updated_at || v.closing.closed_at)}`);
      if (v.closing.notes) doc.footer!.push(`Note: ${v.closing.notes}`);
    }
    doc.footer!.push(`Printed ${printedAt}${who ? ' by ' + who : ''}`, '', 'Signature: ______________');
    return doc;
  }

  orderLabel(t: string): string {
    return this.orderTypeLabel[t as OrderType] || t;
  }

  trackByDate(_: number, c: DayClosing) { return c.business_date; }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
