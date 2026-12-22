import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { PrintHostComponent } from '../../shared/print-host/print-host.component';
import { PrintHostService } from '../../shared/print-host/print-host.service';
import { ReceiptChoiceComponent } from '../../shared/receipt-choice.component';
import { BillApi } from '../api/bill.api';
import { AuthApi } from '../api/auth.api';
import { Bill } from '../models/bill.model';
import { DEFAULT_RECEIPT_SHOP } from './printer.service';
import { defaultPrinterSettings, PrinterSettings, PrinterSettingsService } from './printer-settings.service';
import { PRINT_DESKTOP, printErrorMessage, ReceiptPrintService } from './receipt-print.service';
import { ShopProfileService } from './shop-profile.service';

describe('Cashier print messages', () => {
  it('explains common faults without exposing a Windows printer name', () => {
    for (const [status, hint] of [
      ['Offline', 'connection'], ['Paused', 'Resume'], ['PaperOut', 'roll'],
      ['PaperJam', 'jam'], ['DoorOpen', 'cover'],
    ]) {
      const message = printErrorMessage(new Error('POS-58-Series reports ' + status));
      expect(message).toContain(hint);
      expect(message).not.toContain('POS-58-Series');
    }
  });

  it('keeps unknown failures private and warns about duplicate prints', () => {
    const fault = new Error('Unexpected response from POS-58-Series');
    expect(printErrorMessage(fault)).toBe('Check the print queue before retrying.');
    expect(printErrorMessage(fault, 'Check Printer settings.')).toBe('Check Printer settings.');
  });
});

@Component({
  standalone: true,
  imports: [ReceiptChoiceComponent, PrintHostComponent],
  template: '<app-receipt-choice /><app-print-host />',
})
class DesktopPrintFixture {}

function printSession() {
  return { isCurrentSession: () => true, isLoggedIn: () => true, getCurrentShopId: () => 1 };
}

describe('Windows desktop receipts', () => {
  const queue = { name: 'POS-58-Series', port: 'USB001', status: 'Normal' };
  const bill = () => ({
    id: 21496, print_count: 0, items: [{ name: 'Cold Milo', price: 160, qty: 1 }],
    payment_mode: 'UPI', grand_total: 160,
  } as Bill);
  let printer: ReceiptPrintService;
  let store: { value: PrinterSettings; save(s: PrinterSettings): boolean };
  let mark: jasmine.Spy;
  let list: jasmine.Spy;
  let spool: jasmine.Spy;
  let dialog: jasmine.Spy;
  let request: jasmine.Spy;

  beforeEach(() => {
    request = spyOn(window, 'fetch');
    dialog = spyOn(window, 'print');
    store = { value: { ...defaultPrinterSettings(), method: 'browser' }, save(s) { this.value = s; return true; } };
    mark = jasmine.createSpy().and.returnValue(of({ print_count: 1 }));
    list = jasmine.createSpy().and.resolveTo([queue]);
    spool = jasmine.createSpy().and.callFake(async ({ data, copies }) => ({ bytes: atob(data).length, copies }));
    TestBed.configureTestingModule({ providers: [
      { provide: BillApi, useValue: { markPrinted: mark } },
      { provide: AuthApi, useValue: printSession() },
      { provide: ShopProfileService, useValue: { receipt: async () => DEFAULT_RECEIPT_SHOP } },
      { provide: PrinterSettingsService, useValue: store },
      { provide: PRINT_DESKTOP, useValue: { platform: 'win32', version: '1', printers: list, print: spool } },
    ] });
    printer = TestBed.inject(ReceiptPrintService);
    TestBed.createComponent(PrintHostComponent).detectChanges();
  });

  it('prints the first bill and the next directly with no helper, extra feed or displayed device name', async () => {
    const first = printer.printBill(bill());
    const choice = TestBed.createComponent(DesktopPrintFixture);
    choice.detectChanges();
    const el: HTMLElement = choice.nativeElement;
    expect(el.textContent).not.toMatch(/browser|Windows kit|Start Printer|POS-58-Series/i);
    el.querySelector<HTMLButtonElement>('app-pos58-setup button')!.click();
    expect((await first).printed).toBeTrue();
    expect((await printer.printBill({ ...bill(), id: 21497 })).printed).toBeTrue();
    expect(list).toHaveBeenCalledTimes(1);
    expect(spool).toHaveBeenCalledTimes(2);
    expect(mark).toHaveBeenCalledTimes(2);
    expect(request).not.toHaveBeenCalled();
    expect(dialog).not.toHaveBeenCalled();
    for (const call of spool.calls.all()) {
      const { name, copies, data } = call.args[0];
      expect(name).toBe(queue.name);
      expect(copies).toBe(1);
      const bytes = atob(data);
      expect(bytes.startsWith('\x1b@\x1dv0')).toBeTrue();
      let offset = 2;
      while (bytes.startsWith('\x1dv0', offset)) offset += 8 + 48 * bytes.charCodeAt(offset + 6);
      expect(bytes.length).toBe(offset);
      expect(bytes.slice(-48)).toMatch(/[^\x00]/);
    }
  });

  it('uses the same setup for day close and tests without ever recording a sale', async () => {
    const doc = { title: 'Day close', sections: [{ rows: [{ label: 'Total', value: '160.00' }] }] };
    const first = printer.printDoc(doc);
    expect(printer.pendingBill()).toBe('report');
    printer.finishPrinterChoice('cancel');
    await first;
    expect(spool).not.toHaveBeenCalled();
    const second = printer.printDoc(doc);
    await printer.activatePos58();
    printer.finishPrinterChoice('usb');
    await second;
    await printer.printTest(store.value);
    expect(spool).toHaveBeenCalledTimes(2);
    expect(mark).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(dialog).not.toHaveBeenCalled();
  });

  it('never falls back to a helper or records a print when a Windows handoff fails', async () => {
    await printer.activatePos58();
    spool.and.rejectWith(new Error('Printer offline'));
    await expectAsync(printer.printBill(bill())).toBeRejectedWithError(/offline/);
    spool.and.resolveTo({ bytes: 1, copies: 1 });
    await expectAsync(printer.printBill(bill())).toBeRejectedWithError(/queue/);
    expect(spool).toHaveBeenCalledTimes(2);
    expect(mark).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(dialog).not.toHaveBeenCalled();
  });

  it('routes only LAN jobs to the separately configured Print Bridge', async () => {
    request.and.callFake(async (_url, opts) => {
      const job = JSON.parse(opts.body);
      return Response.json({ ok: true, bytes: atob(job.data).length, copies: job.copies });
    });
    await printer.printTest({ ...store.value, method: 'bridge', target: { type: 'network', host: '192.168.0.4', port: 9100 } });
    expect(request).toHaveBeenCalledTimes(1);
    expect(list).not.toHaveBeenCalled();
    expect(spool).not.toHaveBeenCalled();
    expect(dialog).not.toHaveBeenCalled();
  });
});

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

  async function confirmJob(_url: string, opts: RequestInit) {
    const job = JSON.parse(opts.body as string);
    return Response.json({ ok: true, bytes: atob(job.data).length, copies: job.copies });
  }

  beforeEach(() => {
    request = spyOn(window, 'fetch');
    markPrinted = jasmine.createSpy('markPrinted').and.returnValue(of({ print_count: 1 }));
    TestBed.configureTestingModule({ providers: [
      { provide: BillApi, useValue: { markPrinted } },
      { provide: AuthApi, useValue: printSession() },
      { provide: ShopProfileService, useValue: { receipt: async () => DEFAULT_RECEIPT_SHOP } },
      { provide: PrinterSettingsService, useValue: { value: { ...settings } } },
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
    request.and.callFake(confirmJob);
    expect(await printer.printBill(sale)).toEqual({ printed: true, duplicate: false });
    expect(markPrinted).toHaveBeenCalledOnceWith(21496);
    expect(sale.print_count).toBe(1);
  });

  it('never sends a different shop’s bill or a receipt that changed session while loading', async () => {
    await expectAsync(printer.printBill({ ...bill(), shop_id: 2 })).toBeRejectedWithError(/shop changed/);
    const pending = printer.printBill({ ...bill(), shop_id: 1 });
    spyOn(TestBed.inject(AuthApi), 'isCurrentSession').and.returnValue(false);
    await expectAsync(pending).toBeRejectedWithError(/shop changed/);
    expect(request).not.toHaveBeenCalled();
    expect(markPrinted).not.toHaveBeenCalled();
  });

  it('does not post an old print audit into a new session after a successful handoff', async () => {
    request.and.callFake(async (url, opts) => {
      spyOn(TestBed.inject(AuthApi), 'isCurrentSession').and.returnValue(false);
      return confirmJob(url, opts);
    });
    expect((await printer.printBill(bill())).printed).toBeTrue();
    expect(request).toHaveBeenCalledTimes(1);
    expect(markPrinted).not.toHaveBeenCalled();
  });

  it('preserves a Windows error without retrying or launching the browser dialog', async () => {
    const browser = spyOn(window, 'print');
    request.and.resolveTo(Response.json({ ok: false, message: 'POS-58-Series is paused' }, { status: 502 }));
    await expectAsync(printer.printBill(bill())).toBeRejectedWithError('POS-58-Series is paused');
    expect(markPrinted).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
    expect(browser).not.toHaveBeenCalled();
  });

  describe('Switching the Windows browser till to direct USB', () => {
    const queue = { name: 'POS-58-Series', port: 'USB001:', status: 'Normal' };
    let store: { value: PrinterSettings; save: jasmine.Spy };
    let dialog: jasmine.Spy;
    let printers: jasmine.Spy;

    beforeEach(() => {
      store = TestBed.inject(PrinterSettingsService) as unknown as typeof store;
      store.value = { ...settings, method: 'browser', autoPrint: false, markDuplicates: false,
        copies: 3, autoCut: true, openDrawer: true, bridgeToken: 'local' };
      store.save = jasmine.createSpy('save').and.callFake((next: PrinterSettings) => {
        store.value = next;
        return true;
      });
      dialog = spyOn(window, 'print');
      spyOn(printer, 'bridgeHealth').and.resolveTo({ version: '1.0.1', platform: 'win32' });
      printers = spyOn(printer, 'bridgePrinters').and.resolveTo([queue]);
    });

    afterEach(() => {
      expect(request).not.toHaveBeenCalled();
      expect(markPrinted).not.toHaveBeenCalled();
      expect(dialog).not.toHaveBeenCalled();
      expect(printer.connectingUsb).toBeFalse();
    });

    it('saves the sole USB receipt printer with one copy, no extra feed and the same café layout', async () => {
      printers.and.resolveTo([queue, { name: 'Office printer', port: 'USB002' }]);
      expect(await printer.activatePos58()).toBe(queue.name);
      expect(store.save).toHaveBeenCalledOnceWith(jasmine.objectContaining({
        target: { type: 'system', name: queue.name }, method: 'bridge', matchBrowser: true, paper: 58,
        copies: 1, columns: 32, tearFeed: 0, autoCut: false, openDrawer: false, autoPrint: false,
        markDuplicates: false, bridgeToken: 'local',
      }));
      expect(printer.direct58Name).toBe(queue.name);
    });

    it('leaves browser printing unchanged for ambiguous, unnamed, network, offline and unknown queues', async () => {
      for (const queues of [
        [], [queue, { ...queue, port: 'USB002' }], [{ ...queue, port: 'IP_192.168.10.1' }],
        [{ ...queue, port: undefined }], [{ ...queue, name: 'Microsoft Print to PDF' }],
        [{ ...queue, status: 'Offline' }], [{ ...queue, status: 'PaperOut' }], [{ ...queue, status: 'Unknown' }],
      ]) {
        printers.and.resolveTo(queues);
        await expectAsync(printer.activatePos58()).toBeRejected();
      }
      expect(store.save).not.toHaveBeenCalled();
      expect(store.value.method).toBe('browser');
    });

    it('avoids concurrent setup, browser test or sale while checking, and respects another tab', async () => {
      let release!: (queues: (typeof queue)[]) => void;
      printers.and.returnValue(new Promise(resolve => { release = resolve; }));
      const pending = printer.activatePos58();
      await expectAsync(printer.activatePos58()).toBeRejectedWithError(/progress/);
      await expectAsync(printer.printTest(store.value)).toBeRejectedWithError(/setup/);
      await expectAsync(printer.printBill(bill())).toBeRejectedWithError(/setup/);
      store.value = { ...store.value, method: 'none' };
      release([queue]);
      await expectAsync(pending).toBeRejectedWithError(/changed/);
      expect(store.save).not.toHaveBeenCalled();
    });

    it('reports a blocked save instead of claiming activation', async () => {
      store.save.and.returnValue(false);
      await expectAsync(printer.activatePos58()).toBeRejectedWithError(/Could not save/);
      expect(printer.direct58Name).toBe('');
    });
  });

  describe('Windows 58 mm browser jobs', () => {
    let store: { value: PrinterSettings; save: jasmine.Spy };
    let dialog: jasmine.Spy;

    beforeEach(() => {
      spyOnProperty(navigator, 'userAgent', 'get').and.returnValue('Windows NT 10.0');
      store = TestBed.inject(PrinterSettingsService) as unknown as typeof store;
      store.value = { ...settings, method: 'browser', paper: 58, keepBrowser: false };
      store.save = jasmine.createSpy('save').and.callFake((next: PrinterSettings) => {
        store.value = next;
        return true;
      });
      dialog = spyOn(window, 'print').and.callFake(() => window.dispatchEvent(new Event('afterprint')));
      TestBed.createComponent(PrintHostComponent).detectChanges();
    });

    it('allows skipping a saved sale or reprint without printing, recording, or accessing the helper', async () => {
      const pending = printer.printBill({ ...bill(), print_count: 1 });
      expect(printer.pendingBill()).toBe(21496);
      await expectAsync(printer.printBill(bill())).toBeRejectedWithError(/previous bill/);
      printer.finishPrinterChoice('cancel');
      expect(await pending).toEqual({ printed: false, duplicate: false });
      expect(printer.pendingBill()).toBeNull();
      expect(request).not.toHaveBeenCalled();
      expect(dialog).not.toHaveBeenCalled();
      expect(markPrinted).not.toHaveBeenCalled();
      expect(store.save).not.toHaveBeenCalled();
    });

    it('keeps setup optional and device details private when a direct print cannot start', async () => {
      const pending = printer.printBill(bill());
      spyOn(printer, 'activatePos58').and.rejectWith(new Error('POS-58-Series reports Offline'));
      const fixture = TestBed.createComponent(ReceiptChoiceComponent);
      fixture.detectChanges();
      const prompt = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
      expect(prompt.querySelector('details')?.open).toBeFalse();
      expect(prompt.innerText).toContain('Bill #21496 saved');
      expect(prompt.innerText).not.toMatch(/AT POS|58 mm|Windows kit/);
      prompt.querySelector<HTMLButtonElement>('app-pos58-setup button')!.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(prompt.querySelector('[role=alert]')?.textContent).toContain('offline');
      expect(prompt.textContent).not.toContain('POS-58-Series');
      prompt.querySelector<HTMLButtonElement>('footer button')!.click();
      expect((await pending).printed).toBeFalse();
      expect(dialog).not.toHaveBeenCalled();
      expect(request).not.toHaveBeenCalled();
      expect(markPrinted).not.toHaveBeenCalled();
    });

    it('does not send through another tab’s newly selected printer', async () => {
      const pending = printer.printBill(bill());
      store.value = { ...settings, method: 'bridge' };
      printer.finishPrinterChoice('browser');
      expect((await pending).printed).toBeFalse();
      expect(request).not.toHaveBeenCalled();
      expect(dialog).not.toHaveBeenCalled();
      expect(markPrinted).not.toHaveBeenCalled();
    });

    it('keeps a failed USB choice pending, then sends two separate trimmed reprints after one setup', async () => {
      const pending = printer.printBill({ ...bill(), print_count: 1 });
      spyOn(printer, 'bridgeHealth').and.resolveTo({ version: '1', platform: 'win32' });
      const list = spyOn(printer, 'bridgePrinters').and.resolveTo([]);
      await expectAsync(printer.activatePos58()).toBeRejectedWithError(/No POS-58/);
      expect(printer.pendingBill()).toBe(21496);
      expect(request).not.toHaveBeenCalled();
      expect(markPrinted).not.toHaveBeenCalled();
      list.and.resolveTo([{ name: 'POS-58-Series', port: 'USB001', status: 'Normal' }]);
      await printer.activatePos58();
      request.and.callFake(confirmJob);
      printer.finishPrinterChoice('usb');
      expect((await pending).duplicate).toBeTrue();
      expect((await printer.printBill({ ...bill(), print_count: 2 })).duplicate).toBeTrue();
      expect(dialog).not.toHaveBeenCalled();
      expect(markPrinted).toHaveBeenCalledTimes(2);
      expect(request).toHaveBeenCalledTimes(2);
      for (const call of request.calls.all()) {
        const job = JSON.parse(call.args[1].body);
        expect(job.copies).toBe(1);
        const data = atob(job.data);
        expect(data.startsWith('\x1b@\x1dv0')).toBeTrue();
        let offset = 2;
        while (data.startsWith('\x1dv0', offset)) {
          const rows = data.charCodeAt(offset + 6);
          offset += 8 + 48 * rows;
        }
        expect(data.slice(10, 10 + 48)).toMatch(/[^\x00]/);
        expect(data.slice(offset - 48, offset)).toMatch(/[^\x00]/);
        expect(data.length).toBe(offset); // No trailing line advance, cut or form feed.
      }
    });

    it('prints successive browser receipts from the logo to the actual footer with no 58 mm tear guide', async () => {
      store.value = { ...store.value, keepBrowser: true, useRollLength: true };
      dialog.and.callFake(() => {
        const area = document.getElementById('printArea')!;
        const receipt = area.querySelector<HTMLElement>('.rc')!;
        expect(receipt.querySelector('.rc-guide')).toBeNull();
        expect(receipt.firstElementChild?.firstElementChild?.classList.contains('rc-logo')).toBeTrue();
        expect(receipt.lastElementChild?.textContent).toContain(DEFAULT_RECEIPT_SHOP.thanks);
        expect(getComputedStyle(receipt).paddingBottom).toBe('0px');
        expect(document.getElementById('receipt-page')?.textContent).toContain('size: auto; margin: 0');
        window.dispatchEvent(new Event('afterprint'));
      });
      await printer.printBill(bill());
      await printer.printBill({ ...bill(), id: 21497, print_count: 1 });
      expect(dialog).toHaveBeenCalledTimes(2);
      expect(request).not.toHaveBeenCalled();
      expect(markPrinted).toHaveBeenCalledTimes(2);
    });

    it('uses the dialog once or keeps it for future bills only when requested', async () => {
      const first = printer.printBill(bill());
      printer.finishPrinterChoice('browser');
      await first;
      expect(store.save).not.toHaveBeenCalled();
      const second = printer.printBill(bill());
      expect(printer.pendingBill()).toBe(21496);
      store.save.and.returnValue(false);
      expect(() => printer.finishPrinterChoice('browser', true)).toThrowError(/remember/);
      expect(dialog).toHaveBeenCalledTimes(1);
      store.save.and.callFake((next: PrinterSettings) => { store.value = next; return true; });
      printer.finishPrinterChoice('browser', true);
      await second;
      expect(store.value.keepBrowser).toBeTrue();
      await printer.printBill(bill());
      expect(dialog).toHaveBeenCalledTimes(3);
      expect(request).not.toHaveBeenCalled();
    });

    it('does not prompt on 80 mm paper', async () => {
      store.value.paper = 80;
      await printer.printBill(bill());
      expect(dialog).toHaveBeenCalledTimes(1);
      expect(request).not.toHaveBeenCalled();
    });
  });

  describe('58 mm receipt graphics', () => {
    let usb: PrinterSettings;
    let browser: jasmine.Spy;

    beforeEach(() => {
      browser = spyOn(window, 'print').and.callFake(() => window.dispatchEvent(new Event('afterprint')));
      request.and.callFake(confirmJob);
      usb = TestBed.inject(PrinterSettingsService).value;
      Object.assign(usb, { matchBrowser: true, copies: 2, openDrawer: true, tearFeed: 1 });
      TestBed.createComponent(PrintHostComponent).detectChanges();
    });

    function lastJob() {
      const job = JSON.parse(request.calls.mostRecent().args[1].body);
      return { copies: job.copies, bytes: atob(job.data) };
    }

    it('previews a full sample at print resolution without using paper or recording a sale', async () => {
      const { dots, pageMm } = await printer.previewReceipt({ ...usb, method: 'browser' });
      expect(dots.width).toBe(384);
      expect(dots.height).toBeGreaterThan(400);
      expect(Math.abs(pageMm - dots.height / 8)).toBeLessThan(3);
      expect(document.getElementById('printArea')).toBeNull();
      expect(request).not.toHaveBeenCalled();
      expect(browser).not.toHaveBeenCalled();
      expect(markPrinted).not.toHaveBeenCalled();
    });

    it('sends one short test as 384-dot strips with just the chosen feed and no drawer kick', async () => {
      await printer.printTest(usb);
      const { copies, bytes } = lastJob();
      expect(copies).toBe(1);
      expect(bytes.slice(0, 2)).toBe('\x1b@');
      let offset = 2, rows = 0;
      while (bytes.startsWith('\x1dv0', offset)) {
        const count = bytes.charCodeAt(offset + 6);
        expect(bytes.slice(offset + 3, offset + 6)).toBe('\x00\x30\x00');
        expect(bytes.charCodeAt(offset + 7)).toBe(0);
        rows += count;
        offset += 8 + 48 * count;
      }
      expect(rows).toBeGreaterThan(100);
      expect(rows).toBeLessThan(400);
      expect(bytes.slice(offset)).toBe('\x1bd\x01');
      expect(request).toHaveBeenCalledTimes(1);
      expect(browser).not.toHaveBeenCalled();
      expect(markPrinted).not.toHaveBeenCalled();
    });

    it('keeps printer text for other widths, network queues and USB without graphics selected', async () => {
      await printer.printTest({ ...usb, paper: 80 });
      await printer.printTest({ ...usb, target: { type: 'network', host: '192.168.1.12', port: 9100 } });
      await printer.printTest({ ...usb, matchBrowser: false });
      expect(request).toHaveBeenCalledTimes(3);
      for (const call of request.calls.all()) {
        expect(atob(JSON.parse(call.args[1].body).data)).toContain('Tear below this line');
      }
      await printer.printTest({ ...usb, method: 'browser' });
      expect(browser).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledTimes(3);
    });

    it('records confirmed graphics jobs only and reprints a cash bill once with no drawer kick', async () => {
      const sale = bill();
      sale.payment_mode = 'CASH';
      request.and.resolveTo(Response.json({ ok: true, bytes: 1, copies: 2 }));
      await expectAsync(printer.printBill(sale)).toBeRejectedWithError(/queue/);
      expect(markPrinted).not.toHaveBeenCalled();
      expect(sale.print_count).toBe(0);
      request.and.callFake(confirmJob);
      expect(await printer.printBill(sale)).toEqual({ printed: true, duplicate: false });
      expect(lastJob().copies).toBe(2);
      expect(lastJob().bytes.startsWith('\x1b@\x1bp')).toBeTrue();
      expect(await printer.printBill(sale)).toEqual({ printed: true, duplicate: true });
      expect(lastJob().copies).toBe(1);
      expect(lastJob().bytes.startsWith('\x1b@\x1dv0')).toBeTrue();
      expect(markPrinted).toHaveBeenCalledTimes(2);
      expect(request).toHaveBeenCalledTimes(3);
      expect(browser).not.toHaveBeenCalled();
    });

    it('keeps the active receipt intact while a competing preview is refused', async () => {
      const host = TestBed.inject(PrintHostService);
      const job = { kind: 'test', label: 'USB TEST', paper: 58, shop: DEFAULT_RECEIPT_SHOP } as const;
      await host.withJob(job, async () => {
        const current = document.getElementById('printArea');
        expect(current?.textContent).toContain('USB TEST');
        await expectAsync(printer.previewReceipt(usb)).toBeRejectedWithError(/already/);
        expect(document.getElementById('printArea')).toBe(current);
      });
      expect(document.getElementById('printArea')).toBeNull();
      expect(request).not.toHaveBeenCalled();
      expect(browser).not.toHaveBeenCalled();
    });
  });
});
