import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { BillApi } from '../api/bill.api';
import { Bill } from '../models/bill.model';
import { DEFAULT_RECEIPT_SHOP } from './printer.service';
import { defaultPrinterSettings, PrinterSettings, PrinterSettingsService } from './printer-settings.service';
import { ReceiptPrintService } from './receipt-print.service';
import { ShopProfileService } from './shop-profile.service';

describe('Direct printer confirmations', () => {
  const settings: PrinterSettings = {
    ...defaultPrinterSettings(), method: 'bridge', target: { type: 'system', name: 'POS-58-Series' },
  };
  const bill = () => ({
    id: 21496, print_count: 0, items: [{ name: 'Cold Milo', price: 160, qty: 1 }],
    payment_mode: 'UPI', grand_total: 160,
  } as Bill);
  let printer: ReceiptPrintService;
  let request: jasmine.Spy;
  let markPrinted: jasmine.Spy;

  beforeEach(() => {
    request = spyOn(window, 'fetch');
    markPrinted = jasmine.createSpy('markPrinted').and.returnValue(of({ print_count: 1 }));
    TestBed.configureTestingModule({ providers: [
      { provide: BillApi, useValue: { markPrinted } },
      { provide: ShopProfileService, useValue: { receipt: async () => DEFAULT_RECEIPT_SHOP } },
      { provide: PrinterSettingsService, useValue: { value: settings } },
    ] });
    printer = TestBed.inject(ReceiptPrintService);
  });

  it('rejects a website, unrelated service, or incomplete printer list at the configured URL', async () => {
    request.and.resolveTo(new Response('<html>Billing</html>'));
    await expectAsync(printer.bridgeHealth()).toBeRejectedWithError(/No valid reply/);
    request.and.resolveTo(Response.json({ ok: true, name: 'other' }));
    await expectAsync(printer.bridgeHealth()).toBeRejectedWithError(/address/);
    request.and.resolveTo(Response.json({ ok: true, printers: [{}] }));
    await expectAsync(printer.bridgePrinters()).toBeRejectedWithError(/incomplete/);
  });

  it('requires an acknowledgement of the full byte and copy counts before recording a bill', async () => {
    const sale = bill();
    for (const body of ['<!doctype html>', '{}', '{"ok":true}', '{"ok":true,"bytes":1,"copies":1}']) {
      request.and.resolveTo(new Response(body));
      await expectAsync(printer.printBill(sale)).toBeRejectedWithError(/queue/);
    }
    expect(markPrinted).not.toHaveBeenCalled();
    expect(sale.print_count).toBe(0);
    request.and.callFake(async (_url: string, opts: RequestInit) => {
      const job = JSON.parse(opts.body as string);
      return Response.json({ ok: true, bytes: atob(job.data).length, copies: job.copies });
    });
    expect(await printer.printBill(sale)).toEqual({ printed: true, duplicate: false });
    expect(markPrinted).toHaveBeenCalledOnceWith(21496);
    expect(sale.print_count).toBe(1);
  });

  it('preserves a Windows error without retrying or launching the browser dialog', async () => {
    const browser = spyOn(window, 'print');
    request.and.resolveTo(Response.json({ ok: false, message: 'POS-58-Series is paused' }, { status: 502 }));
    await expectAsync(printer.printBill(bill())).toBeRejectedWithError('POS-58-Series is paused');
    expect(markPrinted).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
    expect(browser).not.toHaveBeenCalled();
  });
});
