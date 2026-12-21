import { Injectable } from '@angular/core';
import { formatDate } from '@angular/common';
import { receiptLogoBytes } from './receipt-logo';

/**
 * PrinterService — one receipt, three ways to print it
 *
 *  • Browser (any computer or tablet with a printer driver): the print host
 *    renders toReceiptView() as HTML and printPage() opens the print dialog
 *    with a driver roll form or a page as long as the receipt.
 *  • Print Bridge (a small free program on the till PC): buildReceiptBytes()
 *    turns the same view into ESC/POS commands that go to the printer raw —
 *    crisp printer fonts, automatic cut, cash drawer, no dialog.
 *  • Android + RawBT app: the same ESC/POS bytes handed to RawBT.
 *
 * All three use the same numbers, item names and dates as dd/mm/yy.
 */

/** What prints at the top and bottom of every receipt. Empty fields are hidden. */
export interface ReceiptShop {
  name   : string;
  address: string;
  phone  : string;
  gstin  : string;
  fssai  : string;
  social : string;
  thanks : string;
}

/** Used until the shop's own receipt settings have loaded (or when offline). */
export const DEFAULT_RECEIPT_SHOP: ReceiptShop = {
  name   : "KOVAI'S BREW CAFÉ",
  address: 'Saravanampatti, Coimbatore',
  phone  : '+91 63690 46081',
  gstin  : '',
  fssai  : '',
  social : '@kovaisbrewcafe',
  thanks : 'Thank you! Visit again',
};

export type PaperWidth = 58 | 80;

/** CSS uses 96 px per inch. Leave half a millimetre for pagination rounding. */
export function receiptHeightMm(heightPx: number): number {
  return Math.ceil(heightPx * 25.4 / 96 * 10) / 10 + 0.5;
}

/** Characters per line in the printer's normal font (Font A, 12 dots wide). */
export const DEFAULT_COLUMNS: Record<PaperWidth, number> = { 58: 32, 80: 48 };

/** A bill, in whatever shape it comes from (the API or the billing screen). */
export interface ReceiptSource {
  id           : number | string;
  tokenNo?     : number | string | null;
  orderType?   : string | null;              // DINE_IN | TAKEAWAY
  createdAt?   : string | Date | null;
  customerName?: string | null;
  cashier?     : string | null;
  paymentMode? : string | null;              // CASH | UPI | CARD | SPLIT
  cashAmount?  : number | string | null;     // SPLIT parts
  upiAmount?   : number | string | null;
  cardAmount?  : number | string | null;
  cashTendered?: number | string | null;     // cash handed over, for the change line
  couponCode?  : string | null;
  items        : { name: string; qty: number | string; price: number | string }[];
  grandTotal   : number | string;
  status?      : string | null;              // VOID prints a "not valid" banner
  duplicate?   : boolean;                    // a reprint: marked DUPLICATE
}

export interface ReceiptMeta { label: string; value: string; right: string; }

/** Everything a receipt prints, already worked out. */
export interface ReceiptView {
  billNo       : string;
  date         : string;                   // dd/MM/yy
  time         : string;                   // hh:mm AM — empty for back-dated bills
  customer     : string;
  payMode      : string;                   // Cash | UPI | Card | Cash + UPI ...
  token        : string;                   // '' when the bill has no token
  orderType    : string;                   // Dine-in | Takeaway | ''
  cashier      : string;
  meta         : ReceiptMeta[];            // the rows under the header, in order
  lines        : { name: string; qty: number; price: number; amount: number }[];
  qtyCount     : number;
  subtotal     : number;
  discount     : number;                   // subtotal − total, when the total is lower
  discountLabel: string;
  extra        : number;                   // total − subtotal, if the total is ever higher
  total        : number;                   // what was charged (grand_total)
  payments     : { label: string; amount: number }[];   // split payments only
  tendered     : number;                   // cash received (0 = not recorded)
  change       : number;                   // change returned
  hasCash      : boolean;                  // some of it was paid in cash
  duplicate    : boolean;
  voided       : boolean;
}

/** A plain report for the receipt printer (the day-close Z report). */
export interface PrintDocRow { label: string; value?: string; strong?: boolean; }
export interface PrintDocSection { title?: string; rows: PrintDocRow[]; }
export interface PrintDoc {
  title    : string;
  subtitle?: string;
  sections : PrintDocSection[];
  footer?  : string[];
}

export interface EscPosOptions {
  shop       : ReceiptShop;
  columns?   : number;       // characters per line; 32 for 58 mm, 48 for 80 mm
  autoCut?   : boolean;      // printer has a cutter: feed to it and cut
  tearFeed?  : number;
  printLogo? : boolean;
  openDrawer?: boolean;      // kick the cash drawer before printing
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const ORDER_TYPES: Record<string, string> = { DINE_IN: 'Dine-in', TAKEAWAY: 'Takeaway' };

@Injectable({ providedIn: 'root' })
export class PrinterService {

  // ─── Receipt maths ───────────────────────────────────────

  /**
   * The total is always the bill's own grand_total. Any gap between it and
   * the items is shown as its own line, so the printed lines always add up
   * to the amount charged — even for bills edited after completion.
   */
  toReceiptView(src: ReceiptSource): ReceiptView {
    const lines = (src.items || []).map(i => {
      const qty   = Number(i.qty) || 0;
      const price = round2(Number(i.price) || 0);
      return { name: String(i.name || '').trim(), qty, price, amount: round2(price * qty) };
    });
    const subtotal = round2(lines.reduce((s, l) => s + l.amount, 0));
    const total    = round2(Number(src.grandTotal) || 0);
    const gap      = round2(subtotal - total);

    const mode  = String(src.paymentMode || 'CASH').toUpperCase();
    const parts = [
      { label: 'Cash', amount: round2(Number(src.cashAmount) || 0) },
      { label: 'UPI',  amount: round2(Number(src.upiAmount)  || 0) },
      { label: 'Card', amount: round2(Number(src.cardAmount) || 0) },
    ];
    const payments = mode === 'SPLIT' ? parts.filter(p => p.amount > 0) : [];
    const payMode  = mode === 'CASH' ? 'Cash'
                   : mode === 'UPI'  ? 'UPI'
                   : mode === 'CARD' ? 'Card'
                   : mode === 'SPLIT' ? (payments.length ? payments.map(p => p.label).join(' + ') : 'Split')
                   : mode.charAt(0) + mode.slice(1).toLowerCase();

    /* Change is printed only when the cash received covers the cash due. */
    const cashDue  = mode === 'CASH' ? total : mode === 'SPLIT' ? parts[0].amount : 0;
    const given    = round2(Number(src.cashTendered) || 0);
    const tendered = cashDue > 0 && given + 0.009 >= cashDue ? given : 0;

    /* "2026-10-12" (a back-dated bill) is a local date, not UTC midnight */
    const ymd = typeof src.createdAt === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(src.createdAt);
    let when = ymd ? new Date(+ymd[1], +ymd[2] - 1, +ymd[3])
             : src.createdAt ? new Date(src.createdAt as any) : new Date();
    if (isNaN(when.getTime())) when = new Date();
    /* back-dated bills are stored at midnight — their real time isn't known */
    const midnight = when.getHours() === 0 && when.getMinutes() === 0 && when.getSeconds() === 0;
    const code = String(src.couponCode || '').trim();

    const billNo    = String(src.id);
    const date      = formatDate(when, 'dd/MM/yy', 'en-US');
    const time      = midnight ? '' : formatDate(when, 'hh:mm a', 'en-US');
    const token     = src.tokenNo !== null && src.tokenNo !== undefined && src.tokenNo !== '' ? String(src.tokenNo) : '';
    const orderType = ORDER_TYPES[String(src.orderType || '').toUpperCase()] || '';
    const cashier   = String(src.cashier || '').trim();

    const meta: ReceiptMeta[] = [
      { label: 'Bill No:', value: billNo,  right: date },
      { label: 'Payment:', value: payMode, right: time },
    ];
    if (token)          meta.push({ label: 'Token:', value: token, right: orderType });
    else if (orderType) meta.push({ label: 'Order:', value: orderType, right: '' });
    if (cashier)        meta.push({ label: 'Cashier:', value: cashier, right: '' });

    return {
      billNo,
      date,
      time,
      customer: String(src.customerName || '').trim(),
      payMode,
      token,
      orderType,
      cashier,
      meta,
      lines,
      qtyCount: lines.reduce((s, l) => s + l.qty, 0),
      subtotal,
      discount: gap > 0 ? gap : 0,
      discountLabel: code ? `Discount (${code})` : 'Discount',
      extra   : gap < 0 ? -gap : 0,
      total,
      payments,
      tendered,
      change  : tendered ? round2(tendered - cashDue) : 0,
      hasCash : cashDue > 0,
      duplicate: !!src.duplicate,
      voided  : String(src.status || '').toUpperCase() === 'VOID',
    };
  }

  // ─── Browser printing (thermal roll via the print dialog) ───

  private printing = false;

  /**
   * On a fixed driver form Chromium can centre a shorter CSS page vertically.
   * Use the driver's own size for continuous rolls. For exact-size output
   * (e.g. PDF) request the measured length.
   * Measurement uses the same content width and styles as printing.
   * The temporary page size is removed after printing or cancelling, so
   * other pages (reports) keep their normal paper settings.
   */
  async printPage(paperMm: PaperWidth = 58, useRollLength = false): Promise<void> {
    if (this.printing) return;
    const area = document.getElementById('printArea');
    if (!area) throw new Error('Receipt is not ready to print.');

    this.printing = true;
    const style = document.createElement('style');
    style.id = 'receipt-page';
    try {
      await document.fonts.ready;
      // Off-screen measurement also works when screen CSS hides the receipt.
      area.classList.add('print-receipt-wrap--measuring');
      const heightPx = area.getBoundingClientRect().height;
      area.classList.remove('print-receipt-wrap--measuring');
      if (!Number.isFinite(heightPx) || heightPx <= 0 || !area.textContent?.trim()) {
        throw new Error('Receipt has no printable content.');
      }

      const heightMm = receiptHeightMm(heightPx);
      const pageSize = useRollLength ? 'auto' : `${paperMm}mm ${heightMm.toFixed(1)}mm`;
      style.textContent = `
        @page { size: ${pageSize}; margin: 0; }
        @media print {
          html, body, app-root, app-print-host {
            display: block !important;
            width: auto !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            background: #fff !important;
          }
          /* only the receipt prints: not the menu bar, the page or toasts */
          app-root > :not(app-print-host),
          body > :not(app-root):not(#printArea) { display: none !important; }
          #printArea { display: block !important; }
        }
      `;
      document.head.appendChild(style);

      await new Promise<void>((resolve, reject) => {
        const done = () => {
          window.removeEventListener('afterprint', done);
          resolve();
        };
        window.addEventListener('afterprint', done);
        try {
          window.print();
        } catch (error) {
          window.removeEventListener('afterprint', done);
          reject(error);
        }
      });
    } finally {
      area.classList.remove('print-receipt-wrap--measuring');
      style.remove();
      this.printing = false;
    }
  }

  // ─── ESC/POS command bytes ───────────────────────────────

  private readonly LF = 0x0A;   // new line

  private cmd = {
    init:            [0x1B, 0x40],             // ESC @ — initialize printer
    cutFeedPartial:  [0x1D, 0x56, 0x42, 0x00], // GS V 66 0 — feed to the cutter, then partial cut
    alignLeft:       [0x1B, 0x61, 0x00],       // ESC a 0
    alignCenter:     [0x1B, 0x61, 0x01],       // ESC a 1
    alignRight:      [0x1B, 0x61, 0x02],       // ESC a 2
    // ESC ! resets double-strike. Request it after switching back to body text.
    textBody:        [0x1B, 0x21, 0x00, 0x1B, 0x47, 0x01], // ESC ! 0, ESC G 1
    textTall:        [0x1B, 0x21, 0x18],       // ESC ! 24 — bold + double height (same width, so every column still fits)
    textDouble:      [0x1B, 0x21, 0x38],       // ESC ! 56 — bold, double width + height
    boldOn:          [0x1B, 0x45, 0x01],       // ESC E 1 — bold on
    boldOff:         [0x1B, 0x45, 0x00],       // ESC E 0 — bold off
    drawerKick:      [0x1B, 0x70, 0x00, 0x19, 0xFA], // ESC p 0 25 250 — open the cash drawer (pin 2)
    feedLines:       (n: number) => [0x1B, 0x64, n], // ESC d n
  };

  /** Line-building helpers shared by every ESC/POS document. */
  private writer(columns: number) {
    const W = Math.max(24, Math.min(64, Math.round(columns) || 32));
    const bytes: number[] = [];

    /* The printer's code page has no ₹, É or curly quotes — send plain ASCII. */
    const ascii = (s: string) => String(s)
      .replace(/₹/g, 'Rs.')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/·/g, '-')
      .replace(/[^\x20-\x7E]/g, '');
    /* One line only: anything too long ends in "..." */
    const fit = (s: string, w: number) => s.length <= w ? s : w > 3 ? s.slice(0, w - 3).trimEnd() + '...' : s.slice(0, w);
    const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const push = (...args: number[]) => { for (const b of args) bytes.push(b); };
    const line = (str = '') => {
      const t = ascii(str);
      for (let i = 0; i < t.length; i++) bytes.push(t.charCodeAt(i));
      push(this.LF);
    };
    const separator = (char = '-') => line(char.repeat(W));
    /* left text, right text, on one line */
    const lr = (left: string, right: string) => {
      const R = ascii(right), room = Math.max(0, W - R.length - 1);
      line(fit(ascii(left), room).padEnd(W - R.length) + R);
    };
    const center = (s: string) => line(fit(ascii(s), W));
    return { W, bytes, ascii, fit, money, push, line, separator, lr, center };
  }

  private shopTitle(w: ReturnType<PrinterService['writer']>, { shop, printLogo }: EscPosOptions) {
    w.push(...this.cmd.alignCenter);
    if (printLogo) w.push(...receiptLogoBytes());
    w.push(...this.cmd.textTall);
    w.center(shop.name);
    w.push(...this.cmd.textBody);
  }

  private header(w: ReturnType<PrinterService['writer']>, opts: EscPosOptions) {
    this.shopTitle(w, opts);
    const { shop } = opts;
    if (shop.address) w.center(shop.address);
    if (shop.phone)   w.center('Ph: ' + shop.phone);
    if (shop.gstin)   w.center('GSTIN: ' + shop.gstin);
    if (shop.fssai)   w.center('FSSAI Lic. No: ' + shop.fssai);
  }

  private endCommands(opts: EscPosOptions): number[] {
    if (opts.autoCut) return this.cmd.cutFeedPartial;
    const lines = Math.min(5, Math.max(0, Math.round(opts.tearFeed ?? 2)));
    return lines ? this.cmd.feedLines(lines) : [];
  }

  /** RAW bitmap already contains the entire receipt. Only the selected tear feed follows. */
  wrapRaster(bitmap: Uint8Array, opts: EscPosOptions): Uint8Array {
    const start = opts.openDrawer ? [...this.cmd.init, ...this.cmd.drawerKick] : this.cmd.init;
    const end = this.endCommands(opts);
    const job = new Uint8Array(start.length + bitmap.length + end.length);
    job.set(start);
    job.set(bitmap, start.length);
    job.set(end, start.length + bitmap.length);
    return job;
  }

  // ─── Build receipt bytes ─────────────────────────────────

  buildReceiptBytes(r: ReceiptView, opts: EscPosOptions): Uint8Array {
    const w = this.writer(opts.columns ?? DEFAULT_COLUMNS[58]);
    const { W, push, line, separator, lr, center, money } = w;

    // ── Init ──
    push(...this.cmd.init);
    if (opts.openDrawer) push(...this.cmd.drawerKick);

    // ── Header ──
    this.header(w, opts);

    if (r.voided) {
      push(...this.cmd.boldOn);
      center('*** VOID - NOT A VALID BILL ***');
      push(...this.cmd.boldOff);
    } else if (r.duplicate) {
      push(...this.cmd.boldOn);
      center('** DUPLICATE **');
      push(...this.cmd.boldOff);
    }

    // ── Bill info ──
    push(...this.cmd.alignLeft);
    separator('-');
    push(...this.cmd.boldOn);
    for (const m of r.meta) {
      let value = m.value;
      // Keep a three-way split and its time on one 32-column line.
      if (m.label === 'Payment:' && r.payments.length > 1) {
        const room = W - m.label.length - m.right.length - 2;
        if (value.length > room) value = r.payments.map(p => p.label).join('+');
        if (value.length > room) value = 'Split'; // amounts still follow the total
      }
      lr(`${m.label} ${value}`, m.right);
    }
    push(...this.cmd.boldOff);
    if (r.customer) line(w.fit(w.ascii('Customer: ' + r.customer), W));
    separator('-');

    // ── Big token for takeaway pick-up ──
    if (r.token && r.orderType === 'Takeaway') {
      push(...this.cmd.alignCenter);
      push(...this.cmd.textDouble);
      center(`TOKEN ${r.token}`);
      push(...this.cmd.textBody);
      push(...this.cmd.alignLeft);
      separator('-');
    }

    // ── Items: name | qty | (rate) | amount ──
    const q = W >= 48 ? 4 : 3;
    const a = W >= 48 ? 10 : W >= 42 ? 9 : 8;
    const rateW = W >= 48 ? 9 : W >= 42 ? 8 : 0;
    const cols = (qty: string, rate: string, amt: string) =>
      qty.padStart(q) + (rateW ? ' ' + rate.padStart(rateW) : '') + ' ' + amt.padStart(a);
    push(...this.cmd.boldOn);
    lr('ITEM', cols('QTY', 'RATE', 'AMOUNT'));
    push(...this.cmd.boldOff);
    for (const l of r.lines) {
      const numbers = cols(String(l.qty), money(l.price), money(l.amount));
      // Reserve the numeric columns once. Continuations can use the whole roll.
      let name = w.ascii(l.name).trim();
      let width = W - numbers.length - 1;
      if (width < 1) {
        line(numbers.trimStart());
        width = W;
      }
      do {
        const space = name.length > width ? name.lastIndexOf(' ', width) : -1;
        const end = space > 0 ? space : width;
        const part = name.slice(0, end);
        if (width < W) lr(part, numbers);
        else if (part) line(part);
        name = name.slice(end).trimStart();
        width = W;
      } while (name);
    }
    separator('-');

    // ── Totals ──
    lr(`Sub Total (${r.qtyCount} ${r.qtyCount === 1 ? 'item' : 'items'})`, money(r.subtotal));
    if (r.discount) lr(r.discountLabel, '-' + money(r.discount));
    if (r.extra)    lr('Other charges', money(r.extra));
    separator('=');
    push(...this.cmd.textTall);
    lr('TOTAL', 'Rs.' + money(r.total));
    push(...this.cmd.textBody);
    separator('=');
    for (const p of r.payments) lr('Paid by ' + p.label, money(p.amount));
    if (r.tendered) {
      lr('Cash received', money(r.tendered));
      lr('Change', money(r.change));
    }

    // ── Footer ──
    push(...this.cmd.alignCenter);
    if (r.discount) line(`You saved Rs.${money(r.discount)} today`);
    push(...this.cmd.boldOn);
    if (opts.shop.thanks) center(opts.shop.thanks);
    push(...this.cmd.boldOff);
    if (opts.shop.social) center('Follow us ' + opts.shop.social);
    if (r.voided) center('*** VOID ***');

    w.push(...this.endCommands(opts));
    return new Uint8Array(w.bytes);
  }

  /** The day-close (Z) report and other plain documents. */
  buildDocBytes(doc: PrintDoc, opts: EscPosOptions): Uint8Array {
    const w = this.writer(opts.columns ?? DEFAULT_COLUMNS[58]);
    const { push, separator, lr, center } = w;

    push(...this.cmd.init);
    this.header(w, opts);
    separator('=');
    push(...this.cmd.textTall);
    center(doc.title);
    push(...this.cmd.textBody);
    if (doc.subtitle) center(doc.subtitle);
    push(...this.cmd.alignLeft);

    for (const s of doc.sections) {
      separator('-');
      if (s.title) {
        push(...this.cmd.boldOn);
        w.line(w.fit(w.ascii(s.title.toUpperCase()), w.W));
        push(...this.cmd.boldOff);
      }
      for (const row of s.rows) {
        if (row.strong) push(...this.cmd.boldOn);
        lr(row.label, row.value ?? '');
        if (row.strong) push(...this.cmd.boldOff);
      }
    }
    separator('=');
    push(...this.cmd.alignCenter);
    for (const f of doc.footer || []) center(f);

    w.push(...this.endCommands(opts));
    return new Uint8Array(w.bytes);
  }

  /** Six lines to check the header, date, payment, width and tear position. */
  buildTestBytes(opts: EscPosOptions): Uint8Array {
    const w = this.writer(opts.columns ?? DEFAULT_COLUMNS[58]);
    const { W, push, line, lr, center } = w;
    const now = new Date();
    push(...this.cmd.init);
    this.shopTitle(w, opts);
    push(...this.cmd.alignLeft);
    push(...this.cmd.boldOn);
    lr('TEST PRINT', formatDate(now, 'dd/MM/yy', 'en-US'));
    lr('Payment: UPI', formatDate(now, 'hh:mm a', 'en-US'));
    push(...this.cmd.boldOff);
    line('1234567890'.repeat(Math.ceil(W / 10)).slice(0, W));
    push(...this.cmd.textTall);
    lr('Sample total', 'Rs.560.00');
    push(...this.cmd.textBody);
    push(...this.cmd.alignCenter);
    center(opts.autoCut ? 'End of test' : 'Tear below this line');
    w.push(...this.endCommands(opts));
    return new Uint8Array(w.bytes);
  }

  // ─── Convert to Base64 ───────────────────────────────────

  toBase64(bytes: Uint8Array): string {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  // ─── Hand bytes to the RawBT app (Android) ───────────────

  sendToRawBT(bytes: Uint8Array): void {
    // RawBT URI format: rawbt://base64/<base64-escpos-data>
    window.location.href = `rawbt://base64/${this.toBase64(bytes)}`;
  }

  // ─── Check if running on Android ─────────────────────────

  isAndroid(): boolean {
    return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
  }
}
