import { Component, inject, OnInit, OnDestroy, ViewChild, ElementRef, HostListener, DestroyRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';

import { MenuArtPipe } from '../../shared/menu-art.pipe';
import { BillingShortcuts } from './billing-shortcuts';
import { DraftGuard } from './draft.guard';
import { BillingStore, CartLine } from '../../core/state/billing.store';
import { ProductApi }        from '../../core/api/product.api';
import { BillApi }           from '../../core/api/bill.api';
import { CouponApi }         from '../../core/api/coupon.api';
import { AuthApi }           from '../../core/api/auth.api';
import { apiErrorCode, apiErrorMessage } from '../../core/api/api-error';
import { ToastService }      from '../../core/services/toast.service';
import { ReceiptPrintService, printErrorMessage } from '../../core/services/receipt-print.service';
import { BillingProduct, ProductAddon } from '../../core/models/product.model';
import { Bill, CheckoutRequest, OrderType, ORDER_TYPE_LABEL } from '../../core/models/bill.model';
import { localDateStr } from '../../core/utils/date';

type SingleMode = 'CASH' | 'UPI' | 'CARD';

@Component({
  standalone: true,
  selector: 'app-billing-page',
  imports: [CommonModule, FormsModule, BillingShortcuts, MenuArtPipe],
  templateUrl: './billing.page.html',
  styleUrls: ['./billing.page.scss']
})
export class BillingPage implements OnInit, OnDestroy {

  /* ── deps ── */
  store        = inject(BillingStore);
  productApi   = inject(ProductApi);
  billApi      = inject(BillApi);
  couponApi    = inject(CouponApi);
  authApi      = inject(AuthApi);
  toast        = inject(ToastService);
  receiptPrint = inject(ReceiptPrintService);
  private destroyRef = inject(DestroyRef);
  private draft = inject(DraftGuard);

  readonly orderTypeLabel = ORDER_TYPE_LABEL;

  /* ── catalogue ── */
  products         : BillingProduct[] = [];
  loadingProducts  = false;
  menuError        = '';
  categories       : { id: number; name: string }[] = [{ id: 0, name: 'All' }];
  listView         = false;
  selectedCategory = 'All';
  searchText       = '';

  /* ── order ── */
  cart          : CartLine[] = [];
  customerName  = '';
  orderType     : OrderType = 'DINE_IN';
  paymentMethod : SingleMode | '' = '';

  /* ── split payment ── */
  splitPayment = false;
  splitCash    = 0;
  splitUpi     = 0;
  splitCard    = 0;

  /* ── cash received (for the change) ── */
  cashTendered: number | null = null;

  /* ── coupon ── */
  couponCode     = '';
  couponDiscount = 0;
  couponApplied  = false;
  couponInfo     = '';
  couponChecking = false;
  private couponTimer: any = null;

  /* ── ui state ── */
  errorMsg       = '';
  successMsg     = '';
  get isSaving() { return this.draft.writing === 'hold'; }
  get isCompleting() { return this.draft.writing === 'checkout'; }
  showCart       = false;
  editStock      = false;
  itemCount      = 0;
  private readonly quantities = new Map<number, number>();
  private msgTimer: any = null;

  /* ── after a sale ── */
  lastBill: Bill | null = null;
  reprinting = false;
  printAfter = this.receiptPrint.autoPrint;

  /* ── roles ── */
  isAdmin  = false;
  canManage = false;

  /* ── admin: back-dated billing ── */
  billDate = '';
  todayStr = localDateStr();

  /* ── add-on selection popup ── */
  addonModal: {
    product: BillingProduct;
    addons:  ProductAddon[];
    selected: Set<number>;
    loading: boolean;
  } | null = null;

  /* ── keyboard shortcuts ── */
  showShortcutsHelp = false;
  shortcutBuffer    = '';
  private shortcutTimer: any = null;
  @ViewChild('addonDialog')
  set addonDialog(ref: ElementRef<HTMLDialogElement> | undefined) {
    ref?.nativeElement.showModal();
  }
  @ViewChild('searchInput') searchInputEl!: ElementRef<HTMLInputElement>;
  @ViewChild('catalogue') catalogue!: ElementRef<HTMLElement>;
  @ViewChild('payment') paymentEl!: ElementRef<HTMLElement>;

  /* ════════════════════════════════
     COMPUTED
  ════════════════════════════════ */
  get subtotal(): number {
    return this.store.getTotal();
  }

  get finalTotal(): number {
    const t = Math.round((this.subtotal - this.couponDiscount) * 100) / 100;
    return t > 0 ? t : 0;
  }

  get splitTotal(): number { return +(this.splitCash + this.splitUpi + this.splitCard).toFixed(2); }
  get splitParts(): number { return [this.splitCash, this.splitUpi, this.splitCard].filter(v => v > 0).length; }
  get splitValid(): boolean { return Math.abs(this.splitTotal - this.finalTotal) < 0.01 && this.splitParts >= 2; }

  get paymentChosen(): boolean { return this.splitPayment ? this.splitValid : !!this.paymentMethod; }

  /** Cash the customer owes in notes and coins. */
  get cashDue(): number {
    if (this.splitPayment) return this.splitCash;
    return this.paymentMethod === 'CASH' ? this.finalTotal : 0;
  }

  get changeDue(): number {
    if (!this.cashTendered || this.cashTendered < this.cashDue) return 0;
    return Math.round((this.cashTendered - this.cashDue) * 100) / 100;
  }

  get tenderShort(): number {
    if (!this.cashTendered || !this.cashDue) return 0;
    return this.cashTendered + 0.009 < this.cashDue ? Math.round((this.cashDue - this.cashTendered) * 100) / 100 : 0;
  }

  /** Quick buttons: the exact amount and the next round notes above it. */
  get tenderOptions(): number[] {
    const due = this.cashDue;
    if (!due) return [];
    const out = new Set<number>([due]);
    for (const step of [50, 100, 500, 2000]) {
      const v = Math.ceil(due / step) * step;
      if (v > due) out.add(v);
      if (out.size >= 4) break;
    }
    return [...out].slice(0, 4);
  }

  get manualPriceMissing(): CartLine | undefined {
    return this.cart.find(l => l.is_manual_price && !(l.price > 0));
  }

  get canComplete(): boolean {
    return !(this.printAfter && this.receiptPrint.connectingUsb) &&
      this.cart.length > 0 && this.paymentChosen && !this.tenderShort && !this.isCompleting && !this.isSaving;
  }

  /* ════════════════════════════════
     LIFECYCLE
  ════════════════════════════════ */
  ngOnInit() {
    try { this.listView = localStorage.getItem('kb_menu_layout') === 'list'; } catch { /* Use the grid. */ }
    this.isAdmin   = this.authApi.isAdmin();
    this.canManage = this.authApi.isManagerOrAdmin();

    this.customerName = this.store.getCustomerName();
    this.orderType    = this.store.getOrderType();
    this.showCart     = !!this.store.getBillId();

    this.loadMenu();

    this.store.cart$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(c => {
      this.cart = c;
      this.onCartChanged();
    });
  }

  canLeave(): boolean {
    return this.draft.leaveBilling(!!(this.paymentMethod || this.splitPayment || this.couponCode || this.billDate));
  }

  ngOnDestroy() {
    // Keep the order within this session only. A logout or expired token clears it.
    if (this.authApi.isLoggedIn() && this.cart.length) {
      this.store.setCustomerName(this.customerName);
      this.store.setOrderType(this.orderType);
    }
    clearTimeout(this.couponTimer);
    clearTimeout(this.shortcutTimer);
    clearTimeout(this.msgTimer);
  }

  loadCategories() {
    this.productApi.getAllCategoriesBilling().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => { this.categories = [{ id: 0, name: 'All' }, ...(res?.data || [])]; },
      error: () => {}
    });
  }

  loadMenu() {
    if (this.loadingProducts) return;
    this.refreshProducts();
    this.loadCategories();
  }

  refreshProducts() {
    this.loadingProducts = true;
    this.menuError = '';
    this.productApi.getAllBilling().pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => this.loadingProducts = false)
    ).subscribe({
      next: res => {
        this.products = res || [];
        this.brokenImages.clear();
        this.store.markManualPrices(new Set(this.products.filter(p => p.is_manual_price).map(p => p.id)));
      },
      error: err => {
        this.menuError = apiErrorMessage(err, 'Could not load the menu.');
        if (this.products.length) this.showError(this.menuError);
      }
    });
  }

  private onCartChanged() {
    this.quantities.clear();
    this.itemCount = 0;
    for (const line of this.cart) {
      this.itemCount += line.qty;
      if (!line.is_addon && line.productId != null) {
        this.quantities.set(line.productId, this.cartQty(line.productId) + line.qty);
      }
    }
    if (this.splitPayment) this.rebalanceSplit();
    if (this.couponApplied) this.scheduleCouponCheck();
    if (!this.cart.length) this.cashTendered = null;
  }

  /* ════════════════════════════════
     PRODUCT / FILTER
  ════════════════════════════════ */
  switchView(): void {
    this.listView = !this.listView;
    try { localStorage.setItem('kb_menu_layout', this.listView ? 'list' : 'grid'); } catch { /* Session only. */ }
    this.resetCatalogue();
  }

  resetCatalogue() {
    this.catalogue.nativeElement.scrollTop = 0;
  }

  selectCategory(name: string) {
    this.selectedCategory = name;
    this.resetCatalogue();
    requestAnimationFrame(() => document.querySelector('.cat-btn.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }

  get filteredProducts(): BillingProduct[] {
    let list = this.products;
    if (this.selectedCategory !== 'All') {
      list = list.filter(p => p.category === this.selectedCategory);
    }
    if (this.searchText.trim()) {
      const q = this.searchText.trim().toLowerCase();
      list = list.filter(p => p.name.toLowerCase().includes(q) || (p.shortcut_key || '').toLowerCase() === q);
    }
    return list;
  }

  addProduct(product: BillingProduct) {
    if (this.draft.writing) return;
    if (!product.is_available) {
      if (confirm(`${product.name} is marked SOLD OUT. Put it back on sale and add it?`)) {
        this.setAvailability(product, true, () => this.addProduct(product));
      }
      return;
    }
    const existing = this.cart.find(item => item.productId === product.id && !item.is_addon);
    if (product.is_manual_price && existing) {
      this.afterAdd(product);
      this.showError(`${product.name} is already in the cart — change its price there`);
      return;
    }

    if (product.has_addons) {
      this.openAddonModal(product);
    } else {
      this.store.add(product);
      this.afterAdd(product);
    }
  }

  private afterAdd(product: BillingProduct) {
    // Keep the catalogue open for consecutive taps. A custom item needs a price now.
    if (!product.is_manual_price) return;
    this.showCart = true;
    requestAnimationFrame(() => document.getElementById(`line-price-${product.id}`)?.focus());
  }

  /** Sold out today / back on sale (any user at the till). */
  toggleSoldOut(event: Event, product: BillingProduct) {
    event.stopPropagation();
    const next = !product.is_available;
    if (!next && !confirm(`Mark ${product.name} as SOLD OUT for now?`)) return;
    this.setAvailability(product, next);
  }

  private setAvailability(product: BillingProduct, available: boolean, then?: () => void) {
    this.productApi.setAvailability(product.id, available).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => {
        product.is_available = res.product.is_available;
        this.toast.success(available ? 'Back on sale' : 'Marked sold out', product.name);
        then?.();
      },
      error: err => this.showError(apiErrorMessage(err, 'Could not update the item'))
    });
  }

  openAddonModal(product: BillingProduct) {
    this.addonModal = { product, addons: [], selected: new Set(), loading: true };
    const selection = this.addonModal;
    this.productApi.getAddons(product.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: addons => {
        if (this.addonModal !== selection) return;
        if (!addons.length) {
          // No add-ons → add directly without modal
          this.addonModal = null;
          this.store.add(product);
          this.afterAdd(product);
        } else {
          this.addonModal.addons  = addons;
          this.addonModal.loading = false;
        }
      },
      error: () => {
        if (this.addonModal !== selection) return;
        // On error, add directly
        this.addonModal = null;
        this.store.add(product);
        this.afterAdd(product);
      }
    });
  }

  toggleAddon(addonId: number) {
    if (!this.addonModal) return;
    if (this.addonModal.selected.has(addonId)) {
      this.addonModal.selected.delete(addonId);
    } else {
      this.addonModal.selected.add(addonId);
    }
  }

  confirmAddons() {
    if (!this.addonModal) return;
    const { product, addons, selected } = this.addonModal;
    this.addonModal = null;

    this.store.add(product);
    for (const a of addons) {
      if (selected.has(a.id)) {
        this.store.addAddonItem({ name: a.name, price: Number(a.price) });
      }
    }
    this.afterAdd(product);
  }

  skipAddons() {
    if (!this.addonModal) return;
    const product = this.addonModal.product;
    this.addonModal = null;
    this.store.add(product);
    this.afterAdd(product);
  }

  closeAddonModal() { this.addonModal = null; }

  /* ════════════════════════════════
     CART LINES
  ════════════════════════════════ */
  changeQty(index: number, delta: number) {
    const line = this.cart[index];
    if (!line) return;
    if (line.is_manual_price && delta > 0) return;
    this.store.setQty(index, line.qty + delta);
  }

  updateManualPrice(index: number, value: any) {
    const val = Math.round(Number(value) * 100) / 100;
    if (!Number.isFinite(val) || val < 0) return;
    this.store.setManualPrice(index, val);
  }

  setOrderType(type: OrderType) {
    this.orderType = type;
    this.store.setOrderType(type);
  }

  /* ════════════════════════════════
     COUPON — checked against the cart, applied at completion
  ════════════════════════════════ */
  applyCoupon() {
    const code = this.couponCode.trim().toUpperCase();
    if (!code)            { this.showError('Enter coupon code'); return; }
    if (!this.cart.length) { this.showError('Add items before applying a coupon'); return; }

    this.couponChecking = true;
    this.couponApi.preview(code, this.subtotal).subscribe({
      next: res => {
        this.couponChecking = false;
        this.couponCode     = res.code;
        this.couponDiscount = Number(res.discount) || 0;
        this.couponInfo     = res.description;
        this.couponApplied  = true;
        if (this.splitPayment) this.rebalanceSplit();
      },
      error: err => {
        this.couponChecking = false;
        this.showError(apiErrorMessage(err, 'Invalid coupon'));
      }
    });
  }

  removeCoupon() {
    this.resetCoupon();
    if (this.splitPayment) this.rebalanceSplit();
  }

  resetCoupon() {
    clearTimeout(this.couponTimer);
    this.couponCode     = '';
    this.couponDiscount = 0;
    this.couponApplied  = false;
    this.couponInfo     = '';
  }

  /** The cart changed: work the discount out again for the new total. */
  private scheduleCouponCheck() {
    clearTimeout(this.couponTimer);
    if (!this.cart.length) { this.resetCoupon(); return; }
    this.couponTimer = setTimeout(() => {
      const code = this.couponCode;
      this.couponApi.preview(code, this.subtotal).subscribe({
        next: res => {
          if (!this.couponApplied || this.couponCode !== code) return;
          this.couponDiscount = Number(res.discount) || 0;
          if (this.splitPayment) this.rebalanceSplit();
        },
        error: err => {
          if (!this.couponApplied || this.couponCode !== code) return;
          this.resetCoupon();
          if (this.splitPayment) this.rebalanceSplit();
          this.showError(`Coupon removed: ${apiErrorMessage(err, 'it no longer applies')}`);
        }
      });
    }, 350);
  }

  /* ════════════════════════════════
     PAYMENT
  ════════════════════════════════ */
  selectPayment(mode: SingleMode) {
    if (!this.splitPayment && this.paymentMethod === mode) return;
    this.setSplitPayment(false);
    this.paymentMethod = mode;
    if (mode === 'CASH') this.showPaymentFields();
  }

  private showPaymentFields() {
    requestAnimationFrame(() => {
      const payment = this.paymentEl?.nativeElement;
      if (!payment) return;
      payment.scrollTop = 0;
      payment.scrollIntoView({ block: 'nearest' });
    });
  }

  setSplitPayment(on: boolean) {
    this.splitPayment = on;
    this.splitCash = 0;
    this.splitCard = 0;
    this.splitUpi  = on ? this.finalTotal : 0;
    if (on) {
      this.paymentMethod = '';
      this.showPaymentFields();
    }
    this.cashTendered = null;
  }

  /** Keep the three parts adding up to the total: UPI takes up the rest. */
  onSplitChange(field: 'cash' | 'upi' | 'card') {
    const total = this.finalTotal;
    const clamp = (v: number) => Math.min(Math.max(0, Math.round((Number(v) || 0) * 100) / 100), total);
    this.splitCash = clamp(this.splitCash);
    this.splitUpi  = clamp(this.splitUpi);
    this.splitCard = clamp(this.splitCard);
    if (field === 'upi') {
      this.splitCash = Math.max(0, +(total - this.splitUpi - this.splitCard).toFixed(2));
      if (this.splitCash + this.splitUpi + this.splitCard > total) this.splitCard = Math.max(0, +(total - this.splitUpi).toFixed(2));
    } else {
      this.splitUpi = Math.max(0, +(total - this.splitCash - this.splitCard).toFixed(2));
      if (this.splitCash + this.splitUpi + this.splitCard > total + 0.001) {
        // cash + card already exceed the total: trim the field not being typed in
        if (field === 'cash') this.splitCard = Math.max(0, +(total - this.splitCash).toFixed(2));
        else                  this.splitCash = Math.max(0, +(total - this.splitCard).toFixed(2));
      }
    }
  }

  private rebalanceSplit() {
    this.onSplitChange('cash');
  }

  setTendered(amount: number) {
    this.cashTendered = amount;
  }

  /* ════════════════════════════════
     HOLD (SAVE PENDING)
  ════════════════════════════════ */
  savePending() {
    if (this.isSaving || this.isCompleting) return;
    const items = this.store.linesForApi();
    if (!items.length) { this.showError('Add at least one item'); return; }
    const missing = this.manualPriceMissing;
    if (missing) { this.showError(`Enter a price for ${missing.name}`); return; }

    const customer = this.customerName?.trim() || '';
    this.draft.writing = 'hold';
    const billId  = this.store.getBillId();

    if (billId) {
      this.billApi.updateHold(billId, { customer_name: customer, items, order_type: this.orderType }).pipe(
        takeUntilDestroyed(this.destroyRef), finalize(() => this.draft.writing = null)
      ).subscribe({
        next: () => {
          this.toast.success('Bill held', `Bill #${billId} updated in Pending`);
          this.clearBill();
        },
        error: err => this.showError(apiErrorMessage(err, 'Failed to update bill'))
      });
    } else {
      this.billApi.hold({
        local_id: this.store.saleId(), customer_name: customer, items, order_type: this.orderType, bill_date: this.billDate || null
      }).pipe(
        takeUntilDestroyed(this.destroyRef), finalize(() => this.draft.writing = null)
      ).subscribe({
        next: res => {
          if (res.replayed) {
            const page = res.bill.status === 'PENDING' ? 'Pending' : 'Completed';
            this.toast.warn('Bill already saved', `Review bill #${res.bill_id} in ${page}. This retry made no changes.`);
          } else {
            this.toast.success('Bill held', `Bill #${res.bill_id}${res.token_no ? ' · Token ' + res.token_no : ''} is in Pending`);
          }
          this.clearBill();
        },
        error: err => this.showError(apiErrorMessage(err, 'Failed to hold bill'))
      });
    }
  }

  /* ════════════════════════════════
     COMPLETE — one request: save + complete, safe to retry
  ════════════════════════════════ */
  completeBill() {
    if (this.isCompleting || this.isSaving || (this.printAfter && this.receiptPrint.connectingUsb)) return;
    if (!this.cart.length) { this.showError('Cart is empty'); return; }
    const missing = this.manualPriceMissing;
    if (missing) { this.showError(`Enter a price for ${missing.name}`); return; }
    if (!this.splitPayment && !this.paymentMethod) { this.showError('Select payment method'); return; }
    if (this.splitPayment && !this.splitValid) {
      this.showError(this.splitParts < 2
        ? 'A split payment needs amounts in at least two modes'
        : `Split amounts must add up to ₹${this.finalTotal.toFixed(2)} (now ₹${this.splitTotal.toFixed(2)})`);
      return;
    }
    if (this.tenderShort) { this.showError(`Cash received is ₹${this.tenderShort.toFixed(2)} short`); return; }

    const expectedTotal = this.finalTotal;
    const payload: CheckoutRequest = {
      bill_id:       this.store.getBillId(),
      local_id:      this.store.saleId(),
      items:         this.store.linesForApi(),
      customer_name: this.customerName?.trim() || '',
      order_type:    this.orderType,
      coupon_code:   this.couponApplied ? this.couponCode : null,
      payment_mode:  this.splitPayment ? 'SPLIT' : (this.paymentMethod as SingleMode),
      cash_amount:   this.splitPayment ? this.splitCash : null,
      upi_amount:    this.splitPayment ? this.splitUpi  : null,
      card_amount:   this.splitPayment ? this.splitCard : null,
      cash_tendered: this.cashDue > 0 && this.cashTendered ? this.cashTendered : null,
      bill_date:     this.isAdmin && this.billDate ? this.billDate : null,
    };

    this.draft.writing = 'checkout';
    this.billApi.checkout(payload).pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => this.draft.writing = null)
    ).subscribe({
      next: res => {
        const bill = res.bill;
        this.lastBill = bill;
        if (res.replayed && Math.abs(bill.grand_total - expectedTotal) > 0.009) {
          this.toast.warn('This sale had already gone through',
            `Bill #${bill.id} was saved earlier for ₹${bill.grand_total.toFixed(2)}. Bill any extra items separately.`);
        } else {
          const change = this.lastChange;
          this.toast.success(
            `Bill #${bill.id} completed`,
            `${bill.token_no ? 'Token ' + bill.token_no + ' · ' : ''}₹${bill.grand_total.toFixed(2)}${change ? ' · Change ₹' + change.toFixed(2) : ''}`);
        }
        this.clearBill();
        this.refreshProducts();
        if (this.printAfter && this.receiptPrint.enabled) void this.print(bill);
      },
      error: err => {
        const code = apiErrorCode(err);
        if (code === 'PRICE_CHANGED') {
          const changed = (err.error?.details?.items || []) as { productId: number; name: string; price: number }[];
          this.store.applyPrices(changed);
          this.refreshProducts();
          this.showError(`${apiErrorMessage(err)}. The cart now has the current prices — check the total and complete again.`, 8000);
        } else if (code === 'INVALID_COUPON') {
          this.resetCoupon();
          if (this.splitPayment) this.rebalanceSplit();
          this.showError(`Coupon removed: ${apiErrorMessage(err)}`, 6000);
        } else if (code === 'BILL_CLOSED') {
          this.store.forgetBill();
          this.showError(`${apiErrorMessage(err)}. Press Complete again to bill these items as a new bill.`, 8000);
        } else if (err?.status === 0) {
          this.showError('No connection. Press Complete again when the internet is back — the bill will not be charged twice.', 8000);
        } else {
          this.showError(apiErrorMessage(err, 'Could not complete the bill'), 6000);
        }
      }
    });
  }

  /* ════════════════════════════════
     PRINT
  ════════════════════════════════ */
  private async print(bill: Bill) {
    try {
      await this.receiptPrint.printBill(bill);
    } catch (e) {
      this.toast.error(`Bill #${bill.id} saved · Check printer`, printErrorMessage(e));
    }
  }

  async reprintLast() {
    if (!this.lastBill || this.reprinting) return;
    if (!this.receiptPrint.enabled) {
      this.toast.warn('Printing is off on this device', 'Turn it on under Settings → Printer.');
      return;
    }
    this.reprinting = true;
    try {
      const res = await this.receiptPrint.printBill(this.lastBill);
      if (res.duplicate) this.toast.info('Reprint requested', `Bill #${this.lastBill.id} — marked DUPLICATE`);
    } catch (e) {
      this.toast.error('Check printer', printErrorMessage(e));
    } finally {
      this.reprinting = false;
    }
  }

  get lastChange(): number {
    const b = this.lastBill;
    if (!b || !b.cash_tendered) return 0;
    const due = b.payment_mode === 'CASH' ? b.grand_total : (b.cash_amount || 0);
    return Math.max(0, Math.round((b.cash_tendered - due) * 100) / 100);
  }

  togglePrintAfter() {
    this.printAfter = !this.printAfter;
  }

  /* ════════════════════════════════
     HELPERS
  ════════════════════════════════ */
  confirmClear() {
    if (this.draft.writing) return;
    const question = this.store.getBillId()
      ? 'Discard your changes? The saved bill will stay in Pending.'
      : 'Clear the current order? Choose Hold to save it first.';
    if (confirm(question)) this.clearBill();
  }

  clearBill() {
    this.showCart = false;
    this.editStock = false;
    this.store.clear();
    this.customerName  = '';
    this.orderType     = 'DINE_IN';
    this.paymentMethod = '';
    this.billDate      = '';
    this.splitPayment  = false;
    this.splitCash     = 0;
    this.splitUpi      = 0;
    this.splitCard     = 0;
    this.cashTendered  = null;
    this.resetCoupon();
  }

  /** Prefer the uploaded photo. A failed URL falls back to local artwork. */
  brokenImages = new Set<number>();
  onImgError(p: BillingProduct) { this.brokenImages.add(p.id); }

  trackByLine(index: number, item: CartLine) { return `${index}:${item.productId ?? item.name}`; }
  trackByProduct(_: number, p: BillingProduct) { return p.id; }

  cartQty(productId: number): number {
    return this.quantities.get(productId) ?? 0;
  }

  /* ════════════════════════════════
     KEYBOARD SHORTCUTS
  ════════════════════════════════ */
  get shortcutProducts(): BillingProduct[] {
    return this.products.filter(p => p.shortcut_key);
  }

  /** Products whose shortcut_key starts with the current buffer — for live highlight */
  get shortcutPartialMatches(): BillingProduct[] {
    if (!this.shortcutBuffer) return [];
    const buf = this.shortcutBuffer.toLowerCase();
    return this.products.filter(p => p.shortcut_key?.toLowerCase().startsWith(buf));
  }

  /** Exact match for the current buffer */
  get shortcutExactMatch(): BillingProduct | null {
    if (!this.shortcutBuffer) return null;
    const buf = this.shortcutBuffer.toLowerCase();
    return this.products.find(p => p.shortcut_key?.toLowerCase() === buf) ?? null;
  }

  private appendShortcutBuffer(char: string) {
    clearTimeout(this.shortcutTimer);
    this.shortcutBuffer += char;

    if (this.shortcutPartialMatches.length === 0) {
      this.showError(`No product for code "${this.shortcutBuffer}"`);
      this.shortcutTimer = setTimeout(() => { this.shortcutBuffer = ''; }, 800);
    }
    // No auto-timer: user confirms with Enter, preventing accidental adds when typing slowly
  }

  confirmShortcut() {
    clearTimeout(this.shortcutTimer);
    const buf = this.shortcutBuffer;
    this.shortcutBuffer = '';
    if (!buf) return;
    const product = this.products.find(p => p.shortcut_key?.toLowerCase() === buf.toLowerCase());
    if (product) {
      this.addProduct(product);
      if (product.is_available) this.showSuccess(`Added: ${product.name}`);
    } else {
      this.showError(`No exact match for "${buf}"`);
    }
  }

  clearShortcutBuffer() {
    clearTimeout(this.shortcutTimer);
    this.shortcutBuffer = '';
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(e: KeyboardEvent) {
    if (this.draft.writing) return;
    if (e.target instanceof Element && e.target.closest('app-topbar, dialog')) return;
    const tag = (e.target as HTMLElement)?.tagName?.toLowerCase() || '';
    const inInput = tag === 'input' || tag === 'textarea' || tag === 'select';
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

    // Escape — clear shortcut buffer first, then close modals
    if (e.key === 'Escape') {
      if (this.shortcutBuffer)     { this.clearShortcutBuffer();   return; }
      if (this.addonModal)         { this.closeAddonModal();       return; }
      if (this.showShortcutsHelp)  { this.showShortcutsHelp = false; return; }
      return;
    }

    if (this.addonModal) return;

    // ? — toggle shortcuts help (not inside input)
    if (e.key === '?' && !inInput) {
      this.showShortcutsHelp = !this.showShortcutsHelp;
      return;
    }

    if (this.showShortcutsHelp) return;

    // / or F2 — focus search (also clears any buffer)
    if ((e.key === '/' || e.key === 'F2') && !inInput) {
      e.preventDefault();
      this.clearShortcutBuffer();
      this.showCart = false;
      requestAnimationFrame(() => this.searchInputEl?.nativeElement.focus());
      return;
    }

    if (this.editStock) return;

    // Ctrl+S — Hold (save pending)
    if (e.ctrlKey && key === 's') {
      e.preventDefault();
      if (this.cart.length) this.savePending();
      return;
    }

    // Ctrl+Enter — Complete Bill
    if (e.ctrlKey && e.key === 'Enter') {
      e.preventDefault();
      if (this.cart.length) this.completeBill();
      return;
    }

    // Ctrl+P — reprint the last bill (instead of printing the page)
    if (e.ctrlKey && key === 'p' && this.lastBill) {
      e.preventDefault();
      this.reprintLast();
      return;
    }

    if (e.altKey && !e.ctrlKey) {
      switch (key) {
        case 'c': e.preventDefault(); this.selectPayment('CASH'); return;          // Alt+C — Cash
        case 'u': e.preventDefault(); this.selectPayment('UPI');  return;          // Alt+U — UPI
        case 'k': e.preventDefault(); this.selectPayment('CARD'); return;          // Alt+K — Card
        case 'x': e.preventDefault(); this.setSplitPayment(!this.splitPayment); return; // Alt+X — Split
        case 'd': e.preventDefault(); this.setOrderType('DINE_IN');  return;       // Alt+D — Dine-in
        case 't': e.preventDefault(); this.setOrderType('TAKEAWAY'); return;       // Alt+T — Takeaway
      }
    }

    // When not inside an input field:
    if (!inInput) {
      // Tab — cycle to next category
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.shiftKey && tag === 'body') {
        e.preventDefault();
        const idx  = this.categories.findIndex(c => c.name === this.selectedCategory);
        const next = (idx + 1) % this.categories.length;
        this.selectCategory(this.categories[next]?.name ?? 'All');
        return;
      }

      // Delete — clear buffer if active, otherwise remove 1 from the last cart line
      if (e.key === 'Delete') {
        e.preventDefault();
        if (this.shortcutBuffer) { this.clearShortcutBuffer(); return; }
        if (this.cart.length) this.store.setQty(this.cart.length - 1, this.cart[this.cart.length - 1].qty - 1);
        return;
      }

      // Backspace — remove last character from buffer
      if (e.key === 'Backspace' && this.shortcutBuffer) {
        e.preventDefault();
        clearTimeout(this.shortcutTimer);
        this.shortcutBuffer = this.shortcutBuffer.slice(0, -1);
        return;
      }

      // Enter — confirm current buffer immediately
      if (e.key === 'Enter' && this.shortcutBuffer) {
        e.preventDefault();
        this.confirmShortcut();
        return;
      }

      // Shift+Letter → build the shortcut buffer (Shift required to avoid accidental triggers)
      // e.g. Shift+S → Samosa, Shift+S then Shift+B → SB (Salt Biscuit). Enter confirms.
      if (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey
          && e.key.length === 1 && /[a-zA-Z0-9]/.test(e.key)) {
        e.preventDefault();
        this.appendShortcutBuffer(e.key.toUpperCase());
        return;
      }
    }
  }

  showError(msg: string, ms = 3500) {
    this.errorMsg   = msg;
    this.successMsg = '';
    clearTimeout(this.msgTimer);
    this.msgTimer = setTimeout(() => (this.errorMsg = ''), ms);
  }

  showSuccess(msg: string) {
    this.successMsg = msg;
    this.errorMsg   = '';
    clearTimeout(this.msgTimer);
    this.msgTimer = setTimeout(() => (this.successMsg = ''), 3000);
  }
}
