import { DEFAULT_RECEIPT_SHOP, PrinterService, ReceiptSource } from './printer.service';

/** ESC/POS output used by the Print Bridge and RawBT (no browser printing involved). */
describe('PrinterService ESC/POS receipts', () => {
  let service: PrinterService;

  const bill = (over: Partial<ReceiptSource> = {}): ReceiptSource => ({
    id: 1024,
    tokenNo: 7,
    orderType: 'TAKEAWAY',
    createdAt: '2026-12-20T09:15:00',
    cashier: 'Priya',
    paymentMode: 'CASH',
    cashTendered: 200,
    items: [
      { name: 'Filter Coffee', qty: 2, price: 30 },
      { name: 'A very long item name that will not fit on one line of paper', qty: 1, price: 120 },
    ],
    grandTotal: 180,
    ...over,
  });

  /**
   * What the printer would put on paper: the text of each line and how many
   * columns it takes (double-width text takes two per character).
   * Skips the ESC / GS commands the service sends.
   */
  const paper = (bytes: Uint8Array) => {
    const out: { text: string; width: number; bold: boolean; doubleStrike: boolean }[] = [];
    let text = '', width = 0, wide = 1;
    let bold = false, doubleStrike = false;
    for (let i = 0; i < bytes.length;) {
      const b = bytes[i];
      if (b === 0x1B) {                                  // ESC
        const c = bytes[i + 1];
        if (c === 0x40) { wide = 1; bold = doubleStrike = false; i += 2; continue; } // ESC @
        if (c === 0x70) { i += 5; continue; }            // ESC p m t1 t2
        const n = bytes[i + 2];
        if (c === 0x21) {                                 // ESC ! n replaces prior settings
          wide = n & 0x20 ? 2 : 1;
          bold = !!(n & 0x08);
          doubleStrike = false;
        }
        if (c === 0x45) bold = !!(n & 1);                  // ESC E n
        if (c === 0x47) doubleStrike = !!(n & 1);          // ESC G n
        i += 3; continue;                                // ESC a/E/G/d/! n
      }
      if (b === 0x1D) {                                  // GS
        i += bytes[i + 1] === 0x56 && (bytes[i + 2] === 0x41 || bytes[i + 2] === 0x42) ? 4 : 3;
        continue;
      }
      if (b === 0x0A) { out.push({ text, width, bold, doubleStrike }); text = ''; width = 0; i++; continue; }
      if (b >= 0x20 && b < 0x7f) { text += String.fromCharCode(b); width += wide; }
      i++;
    }
    if (text) out.push({ text, width, bold, doubleStrike });
    return out;
  };
  const text = (bytes: Uint8Array) => paper(bytes).map(l => l.text).join('\n');
  const has = (bytes: Uint8Array, seq: number[]) => {
    outer: for (let i = 0; i <= bytes.length - seq.length; i++) {
      for (let j = 0; j < seq.length; j++) if (bytes[i + j] !== seq[j]) continue outer;
      return true;
    }
    return false;
  };

  beforeEach(() => { service = new PrinterService(); });

  it('builds the header rows: bill/date, payment/time, token/order type, cashier', () => {
    const v = service.toReceiptView(bill());
    expect(v.meta.map(m => m.label)).toEqual(['Bill No:', 'Payment:', 'Token:', 'Cashier:']);
    expect(v.meta[2]).toEqual(jasmine.objectContaining({ value: '7', right: 'Takeaway' }));
    expect(v.date).toBe('20/12/26');
    expect(v.time).toBe('09:15 AM');
  });

  it('works out change from the cash received', () => {
    const v = service.toReceiptView(bill());
    expect(v.total).toBe(180);
    expect(v.tendered).toBe(200);
    expect(v.change).toBe(20);
  });

  it('never prints a line wider than the paper', () => {
    for (const columns of [24, 32, 42, 48, 64]) {
      const bytes = service.buildReceiptBytes(service.toReceiptView(bill()), { shop: DEFAULT_RECEIPT_SHOP, columns });
      for (const l of paper(bytes)) expect(l.width).withContext(`${columns} columns: "${l.text}"`).toBeLessThanOrEqual(columns);
    }
  });

  it('wraps long names and prints the quantity and amount just once', () => {
    const view = service.toReceiptView(bill());
    const receipt = text(service.buildReceiptBytes(view, { shop: DEFAULT_RECEIPT_SHOP }));
    expect(receipt).toMatch(/A very long item\s+1\s+120\.00\nname that will not fit on one\nline of paper/);
    expect(receipt.match(/120\.00/g)?.length).toBe(1);
  });

  it('prints duplicate 21496 on a manual 58 mm roll with emphasized details and only a two-line tail', () => {
    const view = service.toReceiptView({
      id: 21496, duplicate: true, createdAt: '2026-12-20T12:18:00', orderType: 'DINE_IN',
      paymentMode: 'UPI', grandTotal: 560,
      items: [
        { name: 'Club Chicken Sandwich', qty: 1, price: 180 },
        { name: 'Cold Milo', qty: 1, price: 160 },
        { name: 'Pomogranate Fresh Juice', qty: 1, price: 90 },
        { name: 'Class Margherita Pizza', qty: 1, price: 130 }
      ]
    });
    const shop = { ...DEFAULT_RECEIPT_SHOP, name: 'RIVER CAFÉ', phone: '12345', social: '@rivercafe' };
    const bytes = service.buildReceiptBytes(view, { shop, columns: 32, autoCut: false, tearFeed: 2 });
    const rows = paper(bytes);
    expect(rows[0].text).toEqual('RIVER CAFE');
    expect(rows.every(row => row.text.trim() && row.width <= 32)).toBeTrue();
    expect(rows[2].text).toContain('DUPLICATE');
    expect(rows.find(row => row.text.startsWith('Bill No:'))).toEqual(jasmine.objectContaining({
      text: 'Bill No: 21496'.padEnd(24) + '20/12/26', bold: true
    }));
    expect(rows.find(row => row.text.startsWith('Payment:'))).toEqual(jasmine.objectContaining({
      text: 'Payment: UPI'.padEnd(24) + '12:18 PM', bold: true
    }));
    const receipt = rows.map(row => row.text).join('\n');
    expect(receipt).toContain('Order: Dine-in');
    expect(receipt).toMatch(/Club Chicken +1 +180\.00\nSandwich\nCold Milo +1 +160\.00/);
    expect(receipt).toMatch(/Pomogranate Fresh +1 +90\.00\nJuice\nClass Margherita +1 +130\.00\nPizza/);
    expect(receipt).toMatch(/TOTAL +Rs\.560\.00/);
    expect(rows.find(row => row.text.startsWith('Cold Milo'))?.doubleStrike).toBeTrue();
    expect(rows[rows.length - 1].text).toBe('Follow us ' + shop.social);
    expect(bytes).not.toContain(0x0c); // no form feed
    expect(has(bytes, [0x1d, 0x56])).toBeFalse(); // no cutter
    expect(has(bytes.slice(0, -3), [0x1b, 0x64])).toBeFalse();
    expect(Array.from(bytes.slice(-4))).toEqual([0x0a, 0x1b, 0x64, 2]);
  });

  it('checks width, payment and tear position in six test lines without opening the drawer', () => {
    const bytes = service.buildTestBytes({ shop: DEFAULT_RECEIPT_SHOP, openDrawer: true, tearFeed: 1 });
    const rows = paper(bytes);
    expect(rows.length).toBe(6);
    expect(rows[1].text).toMatch(/^TEST PRINT +\d\d\/\d\d\/\d\d$/);
    expect(rows[2].text).toMatch(/^Payment: UPI +\d\d:\d\d [AP]M$/);
    expect(rows[2].bold).toBeTrue();
    expect(rows[3].text).toBe('12345678901234567890123456789012');
    expect(rows[4].text).toMatch(/^Sample total +Rs\.560\.00$/);
    expect(rows[5].text).toBe('Tear below this line');
    expect(has(bytes, [0x1b, 0x70])).toBeFalse();
    expect(has(bytes, [0x1d, 0x56])).toBeFalse();
    expect(Array.from(bytes.slice(-3))).toEqual([0x1b, 0x64, 1]);
  });

  it('keeps three payment methods and the time legible on 58 mm and 80 mm rolls', () => {
    const view = service.toReceiptView(bill({
      paymentMode: 'SPLIT', cashAmount: 50, upiAmount: 60, cardAmount: 70
    }));
    for (const columns of [32, 48]) {
      const bytes = service.buildReceiptBytes(view, { shop: DEFAULT_RECEIPT_SHOP, columns });
      const line = paper(bytes).find(row => row.text.startsWith('Payment:'));
      const methods = columns === 32 ? 'Cash+UPI+Card' : 'Cash + UPI + Card';
      expect(line?.text).toBe(('Payment: ' + methods).padEnd(columns - 8) + '09:15 AM');
      expect(text(bytes)).toMatch(/Paid by Cash +50\.00\nPaid by UPI +60\.00\nPaid by Card +70\.00/);
    }
  });

  it('starts with the shop and feeds only the requested tear space after the footer', () => {
    const shop = { ...DEFAULT_RECEIPT_SHOP, name: 'Cafe' };
    const view = service.toReceiptView(bill());
    for (const tearFeed of [0, undefined, 1, 5, 20]) {
      const bytes = service.buildReceiptBytes(view, { shop, tearFeed });
      expect(paper(bytes)[0].text).toBe('Cafe');
      if (tearFeed === 0) expect(has(bytes, [0x1b, 0x64])).toBeFalse();
      else expect(Array.from(bytes.slice(-3))).toEqual([0x1b, 0x64, Math.min(5, tearFeed ?? 2)]);
    }
    const cut = service.buildReceiptBytes(view, { shop, autoCut: true, tearFeed: 5 });
    expect(has(cut, [0x1b, 0x64])).toBeFalse();
  });

  it('prints the optional cup as a compact one-bit image before the shop name without feeding a blank line', () => {
    const shop = { ...DEFAULT_RECEIPT_SHOP, name: 'Cafe' };
    const view = service.toReceiptView(bill());
    const plain = service.buildReceiptBytes(view, { shop });
    const bytes = service.buildReceiptBytes(view, { shop, printLogo: true });
    const start = bytes.indexOf(0x1d);
    expect(Array.from(bytes.slice(start, start + 8))).toEqual([0x1d, 0x76, 0x30, 0, 6, 0, 60, 0]);
    expect(bytes.slice(0, start)).not.toContain(0x0a);
    const end = start + 8 + 6 * 60;
    expect(bytes.slice(start + 8, end).some(b => b !== 0)).toBeTrue();
    expect(bytes.slice(end)).toEqual(plain.slice(start));
    expect(service.buildTestBytes({ shop, printLogo: true }).slice(start, end)).toEqual(bytes.slice(start, end));
  });

  it('marks reprints DUPLICATE and voided bills VOID', () => {
    const dup = service.buildReceiptBytes(service.toReceiptView(bill({ duplicate: true })), { shop: DEFAULT_RECEIPT_SHOP });
    expect(text(dup)).toContain('DUPLICATE');
    const original = service.buildReceiptBytes(service.toReceiptView(bill()), { shop: DEFAULT_RECEIPT_SHOP });
    expect(text(original)).not.toContain('DUPLICATE');
    const voided = service.buildReceiptBytes(service.toReceiptView(bill({ status: 'VOID' })), { shop: DEFAULT_RECEIPT_SHOP });
    expect(text(voided)).toContain('VOID');
  });

  it('sends plain ASCII: the rupee sign becomes Rs.', () => {
    const bytes = service.buildReceiptBytes(service.toReceiptView(bill()), { shop: DEFAULT_RECEIPT_SHOP });
    expect(Array.from(bytes).every(b => b < 0x80)).toBeTrue();
    expect(text(bytes)).toContain('Rs.');
  });

  it('opens the drawer only when asked, and cuts only with a cutter', () => {
    const kick = [0x1B, 0x70, 0x00, 0x19, 0xFA];
    const cut  = [0x1D, 0x56, 0x42, 0x00];
    const view = service.toReceiptView(bill());
    const plain = service.buildReceiptBytes(view, { shop: DEFAULT_RECEIPT_SHOP });
    expect(has(plain, kick)).toBeFalse();
    expect(has(plain, cut)).toBeFalse();
    const full = service.buildReceiptBytes(view, { shop: DEFAULT_RECEIPT_SHOP, openDrawer: true, autoCut: true });
    expect(has(full, kick)).toBeTrue();
    expect(has(full, cut)).toBeTrue();
  });

  it('prints a Z report document', () => {
    const bytes = service.buildDocBytes({
      title: 'Z REPORT',
      subtitle: 'Day close',
      sections: [{ title: 'Sales', rows: [{ label: 'NET SALES', value: '₹1,234.00', strong: true }] }],
      footer: ['Signature: ____'],
    }, { shop: DEFAULT_RECEIPT_SHOP, columns: 32 });
    const t = text(bytes);
    expect(t).toContain('Z REPORT');
    expect(t).toContain('NET SALES');
    expect(t).toContain('Rs.1,234.00');
    for (const l of paper(bytes)) expect(l.width).withContext(l.text).toBeLessThanOrEqual(32);
  });
});
