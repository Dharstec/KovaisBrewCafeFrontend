import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Pos58SetupComponent } from '../../shared/pos58-setup.component';
import { RouterLink } from '@angular/router';
import { BillApi } from '../../core/api/bill.api';
import { ProductApi } from '../../core/api/product.api';
import { AuthApi } from '../../core/api/auth.api';
import { apiErrorMessage } from '../../core/api/api-error';
import { ToastService } from '../../core/services/toast.service';
import { ReceiptPrintService } from '../../core/services/receipt-print.service';
import { Bill, BillAuditEntry, BillStatus, ORDER_TYPE_LABEL, OrderType, PaymentMode } from '../../core/models/bill.model';
import { BillingProduct } from '../../core/models/product.model';
import { localDateStr } from '../../core/utils/date';

type ListStatus = BillStatus | 'ALL';

const AUDIT_LABEL: Record<string, string> = {
  CREATED: 'Held', UPDATED: 'Changed while held', COMPLETED: 'Completed', EDITED: 'Edited after completion',
  VOIDED: 'Voided', CANCELLED: 'Cancelled', PRINTED: 'Receipt printed', REPRINTED: 'Receipt reprinted',
};

@Component({
  standalone: true,
  selector: 'app-completed-page',
  imports: [CommonModule, FormsModule, RouterLink, Pos58SetupComponent],
  templateUrl: './completed.page.html',
  styleUrls: ['./completed.page.scss']
})
export class CompletedPage implements OnInit {

  private api   = inject(BillApi);
  auth          = inject(AuthApi);
  toast         = inject(ToastService);
  productApi    = inject(ProductApi);
  receiptPrint  = inject(ReceiptPrintService);

  readonly orderTypeLabel = ORDER_TYPE_LABEL;
  readonly auditLabel = AUDIT_LABEL;

  bills: Bill[] = [];
  loading = false;

  /* ROLE */
  isAdmin   = this.auth.isAdmin();
  isManager = this.auth.isManagerOrAdmin();

  /* FILTERS */
  todayStr  = localDateStr();
  startDate = this.todayStr;
  endDate   = this.todayStr;
  status: ListStatus = 'COMPLETED';
  paymentMode: PaymentMode | '' = '';
  orderType: OrderType | '' = '';
  search = '';
  private searchTimer: any = null;

  /* PAGINATION */
  page       = 1;
  limit      = 20;
  total      = 0;
  totalPages = 1;
  pages: number[] = [];

  /* TOTALS */
  cashTotal  = 0;
  upiTotal   = 0;
  cardTotal  = 0;
  grandTotal = 0;
  voidTotal  = 0;
  voidCount  = 0;

  /* PRINT */
  printingId: number | null = null;

  /* VOID DIALOG */
  voidTarget: Bill | null = null;
  voidReason = '';
  voiding    = false;
  voidError  = '';

  /* HISTORY DIALOG */
  history: { bill: Bill; entries: BillAuditEntry[]; loading: boolean } | null = null;

  /* EDIT DIALOG (admin) */
  editModal: {
    bill: Bill;
    items: { productId: number | null; name: string; price: number; qty: number }[];
    customerName: string;
    orderType: OrderType;
    paymentMode: PaymentMode;
    cash: number;
    upi: number;
    card: number;
    reason: string;
    saving: boolean;
    error: string;
    addProductId: number | null;
  } | null = null;

  allProducts: BillingProduct[] = [];
  productsLoaded = false;

  ngOnInit() {
    this.loadBills();
  }

  loadBills() {
    this.loading = true;
    this.api.completed({
      start_date: this.startDate,
      end_date: this.endDate,
      status: this.status,
      payment_mode: this.paymentMode,
      order_type: this.orderType,
      search: this.search.trim(),
      page: this.page,
      limit: this.limit,
    }).subscribe({
      next: res => {
        this.loading    = false;
        this.bills      = res.data || [];
        this.total      = res.total || 0;
        this.totalPages = Math.max(1, res.totalPages || 1);
        this.pages      = this.pageWindow();
        this.cashTotal  = res.summary?.cash_total  || 0;
        this.upiTotal   = res.summary?.upi_total   || 0;
        this.cardTotal  = res.summary?.card_total  || 0;
        this.grandTotal = res.summary?.grand_total || 0;
        this.voidTotal  = res.summary?.void_total  || 0;
        this.voidCount  = res.summary?.void_count  || 0;
      },
      error: err => {
        this.loading = false;
        this.toast.error('Load failed', apiErrorMessage(err, 'Could not fetch bills.'));
      }
    });
  }

  /** At most 7 page buttons around the current page. */
  private pageWindow(): number[] {
    const n = this.totalPages, cur = this.page;
    const start = Math.max(1, Math.min(cur - 3, n - 6));
    return Array.from({ length: Math.min(7, n) }, (_, i) => start + i);
  }

  applyFilters() {
    if (this.startDate && this.endDate && this.startDate > this.endDate) {
      this.toast.warn('Check the dates', 'The start date is after the end date.');
      return;
    }
    this.page = 1;
    this.loadBills();
  }

  setStatus(s: ListStatus) {
    this.status = s;
    this.applyFilters();
  }

  onSearchInput() {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.applyFilters(), 350);
  }

  /* PAGINATION */
  goTo(p: number) { this.page = p; this.loadBills(); }
  next() { if (this.page < this.totalPages) { this.page++; this.loadBills(); } }
  prev() { if (this.page > 1)              { this.page--; this.loadBills(); } }

  payLabel(b: Bill): string {
    if (b.payment_mode !== 'SPLIT') return b.payment_mode || '—';
    const parts = [
      b.cash_amount ? `Cash ₹${b.cash_amount}` : '',
      b.upi_amount ? `UPI ₹${b.upi_amount}` : '',
      b.card_amount ? `Card ₹${b.card_amount}` : '',
    ].filter(Boolean);
    return parts.length ? `Split · ${parts.join(' + ')}` : 'Split';
  }

  /* ══════════════════════════════════════
     PRINT / REPRINT (reprints say DUPLICATE)
  ══════════════════════════════════════ */
  async printBill(bill: Bill) {
    if (this.printingId) return;
    if (!this.receiptPrint.enabled) {
      this.toast.warn('Printing is off on this device', 'Turn it on under Settings → Printer.');
      return;
    }
    this.printingId = bill.id;
    try {
      const res = await this.receiptPrint.printBill(bill);
      if (res.duplicate) this.toast.info('Reprint requested', `Bill #${bill.id} — marked DUPLICATE`);
    } catch (e) {
      this.toast.error('Print failed', apiErrorMessage(e, 'Could not print the receipt.'));
    } finally {
      this.printingId = null;
    }
  }

  /* ══════════════════════════════════════
     VOID (admin / manager) — the bill stays on record
  ══════════════════════════════════════ */
  askVoid(bill: Bill) {
    this.voidTarget = bill;
    this.voidReason = '';
    this.voidError  = '';
  }

  closeVoid() {
    if (!this.voiding) this.voidTarget = null;
  }

  confirmVoid() {
    const bill = this.voidTarget;
    if (!bill || this.voiding) return;
    const reason = this.voidReason.trim();
    if (reason.length < 3) { this.voidError = 'Write why this bill is voided (at least 3 characters).'; return; }
    this.voiding = true;
    this.api.void(bill.id, reason).subscribe({
      next: () => {
        this.voiding = false;
        this.voidTarget = null;
        this.toast.success('Bill voided', `Bill #${bill.id} no longer counts in sales. It stays in Void for the audit.`);
        this.loadBills();
      },
      error: err => {
        this.voiding = false;
        this.voidError = apiErrorMessage(err, 'Could not void the bill');
      }
    });
  }

  /* ══════════════════════════════════════
     HISTORY (audit trail of one bill)
  ══════════════════════════════════════ */
  openHistory(bill: Bill) {
    this.history = { bill, entries: [], loading: true };
    this.api.get(bill.id).subscribe({
      next: res => {
        if (this.history?.bill.id !== bill.id) return;
        this.history = { bill: res, entries: res.audit || [], loading: false };
      },
      error: err => {
        if (this.history) this.history.loading = false;
        this.toast.error('Could not load history', apiErrorMessage(err));
      }
    });
  }

  closeHistory() { this.history = null; }

  /* ══════════════════════════════════════
     EDIT (admin) — corrections after completion
  ══════════════════════════════════════ */
  openEdit(bill: Bill) {
    this.editModal = {
      bill,
      items: bill.items.map(i => ({ productId: i.productId, name: i.name, price: Number(i.price), qty: Number(i.qty) })),
      customerName: bill.customer_name || '',
      orderType: bill.order_type || 'DINE_IN',
      paymentMode: bill.payment_mode || 'CASH',
      cash: bill.cash_amount || 0,
      upi: bill.upi_amount || 0,
      card: bill.card_amount || 0,
      reason: '',
      saving: false,
      error: '',
      addProductId: null
    };

    if (!this.productsLoaded) {
      this.productApi.getAllBilling().subscribe({
        next: res => { this.allProducts = res || []; this.productsLoaded = true; },
        error: () => {}
      });
    }
  }

  closeEdit() { if (!this.editModal?.saving) this.editModal = null; }

  editChangeQty(index: number, delta: number) {
    if (!this.editModal) return;
    const item = this.editModal.items[index];
    const newQty = item.qty + delta;
    if (newQty <= 0) {
      this.editModal.items.splice(index, 1);
    } else {
      item.qty = Math.min(999, newQty);
    }
  }

  editRemoveItem(index: number) {
    this.editModal?.items.splice(index, 1);
  }

  editAddProduct() {
    if (!this.editModal || !this.editModal.addProductId) return;
    const product = this.allProducts.find(p => p.id === Number(this.editModal!.addProductId));
    if (!product) return;

    const existing = this.editModal.items.find(i => i.productId === product.id);
    if (existing) {
      existing.qty++;
    } else {
      this.editModal.items.push({ productId: product.id, name: product.name, price: Number(product.price), qty: 1 });
    }
    this.editModal.addProductId = null;
  }

  get editSubtotal(): number {
    if (!this.editModal) return 0;
    return Math.round(this.editModal.items.reduce((s, i) => s + i.price * i.qty, 0) * 100) / 100;
  }

  /** The original discount is kept, but never more than the new subtotal. */
  get editDiscount(): number {
    const b = this.editModal?.bill;
    if (!b) return 0;
    return Math.min(Number(b.discount_amount || b.coupon_discount || 0), this.editSubtotal);
  }

  get editTotal(): number {
    return Math.round((this.editSubtotal - this.editDiscount) * 100) / 100;
  }

  get editSplitOk(): boolean {
    const m = this.editModal;
    if (!m || m.paymentMode !== 'SPLIT') return true;
    const parts = [m.cash, m.upi, m.card].map(v => Number(v) || 0);
    const sum = Math.round(parts.reduce((s, v) => s + v, 0) * 100) / 100;
    return parts.filter(v => v > 0).length >= 2 && Math.abs(sum - this.editTotal) < 0.01;
  }

  saveEdit() {
    const m = this.editModal;
    if (!m) return;
    if (!m.items.length) { m.error = 'Add at least one item'; return; }
    if (!this.editSplitOk) { m.error = `Split amounts must use two or more modes and add up to ₹${this.editTotal.toFixed(2)}`; return; }
    m.saving = true;
    m.error  = '';

    this.api.editCompleted(m.bill.id, {
      customer_name: m.customerName,
      items: m.items,
      order_type: m.orderType,
      reason: m.reason.trim() || undefined,
      payment_mode: m.paymentMode,
      cash_amount: m.paymentMode === 'SPLIT' ? Number(m.cash) || 0 : null,
      upi_amount: m.paymentMode === 'SPLIT' ? Number(m.upi) || 0 : null,
      card_amount: m.paymentMode === 'SPLIT' ? Number(m.card) || 0 : null,
    }).subscribe({
      next: () => {
        this.toast.success('Bill updated', `Bill #${m.bill.id} has been updated.`);
        this.editModal = null;
        this.loadBills();
      },
      error: err => {
        if (this.editModal) {
          this.editModal.saving = false;
          this.editModal.error  = apiErrorMessage(err, 'Update failed');
        }
      }
    });
  }
}
