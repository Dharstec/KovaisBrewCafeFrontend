import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { defaultPrinterSettings, PrinterSettingsService } from '../../core/services/printer-settings.service';
import { ReceiptPrintService } from '../../core/services/receipt-print.service';
import { ToastService } from '../../core/services/toast.service';
import { SettingsPage } from './settings.page';

describe('Windows USB receipt setup', () => {
  const pdf = { name: 'Microsoft Print to PDF', port: 'PORTPROMPT:' };
  const pos = { name: 'POS-58-Series', port: 'USB001' };
  let fixture: ComponentFixture<SettingsPage>;
  let page: SettingsPage;
  let print: jasmine.SpyObj<ReceiptPrintService>;
  let save: jasmine.Spy;

  beforeEach(() => {
    print = jasmine.createSpyObj('ReceiptPrintService', ['bridgeHealth', 'bridgePrinters', 'printTest']);
    print.bridgeHealth.and.resolveTo({ version: '1', platform: 'win32' });
    print.bridgePrinters.and.resolveTo([pdf, pos]);
    save = jasmine.createSpy('save');
    const value = { ...defaultPrinterSettings(), method: 'browser', paper: 80, columns: 48,
      tearFeed: 5, copies: 3, autoCut: true, openDrawer: true, printLogo: true, autoPrint: false,
      target: { type: 'system', name: 'Office printer' } };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(),
        { provide: PrinterSettingsService, useValue: { value, save } },
        { provide: ReceiptPrintService, useValue: print },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['warn', 'success', 'error']) },
      ],
    });
    fixture = TestBed.createComponent(SettingsPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows the kit and only tests or saves after an explicit choice', async () => {
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.usb-setup a[download]')?.getAttribute('href')).toBe('assets/Windows-USB.zip');
    expect(root.querySelector('.usb-setup code')?.textContent).toBe(window.location.origin);
    expect(page.targetName).toBe('Office printer');
    expect(print.bridgeHealth).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('.usb-setup button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(page.targetName).toBe(pos.name);
    expect(print.printTest).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();

    await page.testPrint();
    const settings = print.printTest.calls.mostRecent().args[0]!;
    expect(settings).toEqual(jasmine.objectContaining({
      method: 'bridge', paper: 58, columns: 32, tearFeed: 2, copies: 1, autoCut: false,
      openDrawer: false, printLogo: false, autoPrint: false, target: { type: 'system', name: pos.name },
    }));
    expect(save).not.toHaveBeenCalled();
    page.savePrinter();
    expect(save).toHaveBeenCalledOnceWith(settings);
  });

  it('requires a manual choice for ambiguous or unrelated queues', async () => {
    for (const queues of [[pdf], [{ ...pos, port: 'IP_10.1.1.1' }], [pos, { name: 'AT POS H58', port: 'USB002' }]]) {
      print.bridgePrinters.and.resolveTo(queues);
      await page.setupPos58();
      expect(page.targetName).toBe('');
      expect(page.missingPrinter).toBeTrue();
      page.savePrinter();
      expect(save).not.toHaveBeenCalled();
    }
    page.targetName = 'AT POS H58';
    await page.listPrinters();
    expect(page.targetName).toBe('AT POS H58');
  });

  it('allows retry after starting the bridge without sending a print', async () => {
    print.bridgeHealth.and.rejectWith(new Error('Offline'));
    await page.setupPos58();
    expect(page.bridgeState).toBe('down');
    expect(page.missingPrinter).toBeTrue();
    expect(print.bridgePrinters).not.toHaveBeenCalled();
    print.bridgeHealth.and.resolveTo({ version: '1', platform: 'win32' });
    await page.checkBridge();
    expect(page.targetName).toBe(pos.name);
    expect(print.printTest).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
