import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { BillLine, OrderType } from '../models/bill.model';

/** A line in the cart. Add-on lines have no productId. */
export interface CartLine extends BillLine {
  is_manual_price: boolean;
  is_addon?: boolean;
}

/** A new id for one sale, sent with every attempt to complete it, so a
 *  retry after a dropped connection can never bill the customer twice. */
function newLocalId(): string {
  const c: Crypto | undefined = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${hex(3)}-${hex(12)}`;
}

/** The bill being rung up. Survives moving between pages (not a reload). */
@Injectable({ providedIn: 'root' })
export class BillingStore {

  private cartSubject = new BehaviorSubject<CartLine[]>([]);
  cart$ = this.cartSubject.asObservable();

  private billId:       number | null = null;
  private customerName: string        = '';
  private orderType:    OrderType     = 'DINE_IN';
  private tokenNo:      number | null = null;
  private localId:      string | null = null;

  /* ── ADD ── */
  add(product: { id: number; name: string; price: number; is_manual_price?: boolean }) {
    const cart  = [...this.cartSubject.value];
    const idx   = cart.findIndex(i => i.productId === product.id && !i.is_addon);
    if (idx >= 0) {
      cart[idx] = { ...cart[idx], qty: cart[idx].qty + 1 };
    } else {
      cart.push({
        productId:       product.id,
        name:            product.name,
        price:           Number(product.price),
        qty:             1,
        is_manual_price: !!product.is_manual_price
      });
    }
    this.cartSubject.next(cart);
  }

  /* ── ADD ADDON LINE ITEM (no productId — not a real product) ── */
  addAddonItem(addon: { name: string; price: number }) {
    this.cartSubject.next([
      ...this.cartSubject.value,
      { productId: null, name: addon.name, price: Number(addon.price), qty: 1, is_manual_price: false, is_addon: true }
    ]);
  }

  /* ── UPDATE QTY of the line at `index` (0 removes it) ── */
  setQty(index: number, qty: number) {
    const cart = this.cartSubject.value
      .map((line, i) => (i === index ? { ...line, qty: Math.min(999, Math.max(0, Math.round(qty))) } : line))
      .filter(line => line.qty > 0);
    this.cartSubject.next(cart);
  }

  removeLine(index: number) {
    this.setQty(index, 0);
  }

  /* ── UPDATE PRICE (manual-price lines only) ── */
  setManualPrice(index: number, price: number) {
    const cart = this.cartSubject.value.map((line, i) =>
      i === index && line.is_manual_price ? { ...line, price } : line
    );
    this.cartSubject.next(cart);
  }

  /** The server says these menu prices changed: use them. */
  applyPrices(changed: { productId: number; price: number }[]) {
    const byId = new Map(changed.map(c => [Number(c.productId), Number(c.price)]));
    const cart = this.cartSubject.value.map(line =>
      line.productId !== null && byId.has(line.productId) && !line.is_manual_price
        ? { ...line, price: byId.get(line.productId)! }
        : line
    );
    this.cartSubject.next(cart);
  }

  /** Mark lines whose product is billed at a typed-in price (after loading a held bill). */
  markManualPrices(manualIds: Set<number>) {
    const cart = this.cartSubject.value;
    if (!cart.some(l => l.productId !== null && manualIds.has(l.productId) !== l.is_manual_price)) return;
    this.cartSubject.next(cart.map(l => ({ ...l, is_manual_price: l.productId !== null && manualIds.has(l.productId) })));
  }

  /* ── LOAD A HELD BILL ── */
  load(items: BillLine[], billId: number | null, name: string | null,
       extras: { orderType?: OrderType | null; tokenNo?: number | null } = {}) {
    this.billId       = billId;
    this.customerName = name?.trim() || '';
    this.orderType    = extras.orderType || 'DINE_IN';
    this.tokenNo      = extras.tokenNo ?? null;
    this.localId      = null;
    this.cartSubject.next(
      items.map(i => ({
        productId:       i.productId ?? null,
        name:            i.name,
        price:           Number(i.price),
        qty:             Number(i.qty),
        is_manual_price: false,
        is_addon:        i.productId === null || i.productId === undefined
      }))
    );
  }

  /* ── HELPERS ── */
  getTotal():        number          { return Math.round(this.cartSubject.value.reduce((s, i) => s + i.price * i.qty, 0) * 100) / 100; }
  getItems():        CartLine[]      { return this.cartSubject.value; }
  getBillId():       number | null   { return this.billId; }
  getCustomerName(): string          { return this.customerName; }
  getOrderType():    OrderType       { return this.orderType; }
  getTokenNo():      number | null   { return this.tokenNo; }

  setCustomerName(name: string)      { this.customerName = name; }
  setOrderType(type: OrderType)      { this.orderType = type; }

  /** The same id for every attempt to complete this sale. */
  saleId(): string {
    if (!this.localId) this.localId = newLocalId();
    return this.localId;
  }

  /** Lines in the shape the API takes. */
  linesForApi(): BillLine[] {
    return this.cartSubject.value.map(l => ({
      productId: l.productId,
      name:      l.name,
      price:     Number(l.price),
      qty:       Number(l.qty)
    }));
  }

  /** Keep the cart but stop pointing at a held bill that can no longer be
   *  completed (it was cancelled on another till): the next completion
   *  creates a fresh bill. */
  forgetBill() {
    this.billId  = null;
    this.tokenNo = null;
    this.localId = null;
  }

  clear() {
    this.billId       = null;
    this.customerName = '';
    this.orderType    = 'DINE_IN';
    this.tokenNo      = null;
    this.localId      = null;
    this.cartSubject.next([]);
  }
}
