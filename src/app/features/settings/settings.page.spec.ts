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
    print = jasmine.createSpyObj('ReceiptPrintService', ['bridgeHealth', 'bridgePrinters', 'printTest', 'previewReceipt']);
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
    expect(root.querySelector('.usb-setup a[download]')?.getAttribute('href')).toBe('assets/Windows-USB.zip?v=1.0.6');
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
      method: 'bridge', paper: 58, columns: 32, tearFeed: 0, copies: 1, autoCut: false,
      openDrawer: false, printLogo: false, autoPrint: false, target: { type: 'system', name: pos.name },
    }));
    expect(save).not.toHaveBeenCalled();
    page.savePrinter();
    expect(save).toHaveBeenCalledOnceWith(settings);
  });

  it('offers native Windows setup, with zero feed by default, without separate helper or Android controls', async () => {
    Object.assign(print, { windowsApp: true, desktop: { platform: 'win32' }, offerUsbSetup: true });
    const settings = TestBed.inject(PrinterSettingsService).value;
    Object.assign(settings, { paper: 58, target: { type: 'system', name: '' } });
    fixture = TestBed.createComponent(SettingsPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.direct-start app-pos58-setup')).toBeTruthy();
    expect(el.textContent).not.toMatch(/Start Printer|Windows kit|RawBT|browser/i);
    el.querySelector<HTMLButtonElement>('.method')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(print.bridgeHealth).not.toHaveBeenCalled();
    expect(print.bridgePrinters).toHaveBeenCalledTimes(1);
    expect(el.querySelector('#br-url')).toBeNull();
    expect(page.s.tearFeed).toBe(0);
    expect(page.s.matchBrowser).toBeTrue();
    expect(page.targetName).toBe(pos.name);
    expect(el.querySelector('#br-name')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    expect(print.printTest).not.toHaveBeenCalled();
    page.setTarget('network');
    fixture.detectChanges();
    expect(el.querySelector('#br-url')).toBeTruthy();
    expect(el.querySelector('#br-host')).toBeTruthy();
  });

  it('previews unsaved settings on screen and clears the image when changing paper or print method', async () => {
    print.previewReceipt.and.resolveTo({ dots: new ImageData(384, 712), pageMm: 90.3 });
    page.onPaperChange(58);
    await page.togglePreview();
    fixture.detectChanges();
    expect(print.previewReceipt.calls.mostRecent().args[0].paper).toBe(58);
    expect(fixture.nativeElement.querySelector('figcaption').textContent).toContain('119 mm unused');
    expect(page.sample?.url).toMatch(/^data:image\/png/);
    page.onPaperChange(80);
    expect(page.sample).toBeUndefined();
    await page.togglePreview();
    await page.setupPos58();
    expect(page.sample).toBeUndefined();
    expect(print.printTest).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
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

  it('recognizes compact AT POS names and reports the Windows port', async () => {
    for (const name of ['ATPOS H58', 'HOP-H58BT', 'AT POS H58BT']) {
      print.bridgePrinters.and.resolveTo([pdf, { name, port: 'USB001:', status: 'Normal' }]);
      await page.setupPos58();
      fixture.detectChanges();
      expect(page.targetName).toBe(name);
      expect(fixture.nativeElement.querySelector('.usb-actions').textContent).toContain('USB001:');
      expect(page.printerIssue).toBe('');
    }
  });

  it('does not send paper to a reported offline or missing printer and recovers on refresh', async () => {
    print.bridgePrinters.and.resolveTo([{ ...pos, status: 'Offline' }]);
    await page.setupPos58();
    expect(page.printerIssue).toContain('Offline');
    await page.testPrint();
    print.bridgePrinters.and.resolveTo([pdf]);
    await page.listPrinters();
    expect(page.printerIssue).toContain('no longer listed');
    await page.testPrint();
    expect(print.printTest).not.toHaveBeenCalled();
    print.bridgePrinters.and.resolveTo([pos]);
    await page.checkBridge();
    expect(page.printerIssue).toBe('');
    await page.testPrint();
    expect(print.printTest).toHaveBeenCalledTimes(1);
  });

  it('shows a failed save and retains the previous active print method', async () => {
    await page.setupPos58();
    save.and.returnValue(false);
    page.savePrinter();
    expect(page.saveError).toContain('Could not save');
    expect(page.targetName).toBe(pos.name);
    expect(page.savedMethod).toContain('Browser');
  });

  it('keeps a print error visible, with no automatic retry', async () => {
    await page.setupPos58();
    print.printTest.and.rejectWith(new Error('Printer is paused'));
    await page.testPrint();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.printer-feedback').textContent).toContain('Printer is paused');
    expect(print.printTest).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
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
