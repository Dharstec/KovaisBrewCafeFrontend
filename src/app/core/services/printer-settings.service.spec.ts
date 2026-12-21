import { defaultPrinterSettings, PrinterSettings, PrinterSettingsService } from './printer-settings.service';

describe('Printer preferences on a till', () => {
  const key = 'kb_printer_settings_v1';
  const usb: PrinterSettings = {
    ...defaultPrinterSettings(), method: 'bridge',
    target: { type: 'system', name: 'POS-58-Series' }, autoPrint: false, tearFeed: 1,
  };
  let original: string | null;
  let store: PrinterSettingsService;

  beforeEach(() => {
    original = localStorage.getItem(key);
    localStorage.removeItem(key);
    store = new PrinterSettingsService();
  });

  afterEach(() => {
    store.ngOnDestroy();
    if (original === null) localStorage.removeItem(key);
    else localStorage.setItem(key, original);
  });

  function notifyStorageChange(storageArea: Storage = localStorage, changedKey: string | null = key) {
    window.dispatchEvent(new StorageEvent('storage', { key: changedKey, storageArea }));
  }

  it('saves the USB queue, operations and feed for the next visit', () => {
    expect(store.save(usb)).toBeTrue();
    store.ngOnDestroy();
    store = new PrinterSettingsService();
    expect(store.value).toEqual(usb);
  });

  it('keeps zero extra lines for the next 58 mm bill after a restart', () => {
    expect(store.save({ ...usb, matchBrowser: true, tearFeed: 0 })).toBeTrue();
    store.ngOnDestroy();
    store = new PrinterSettingsService();
    expect(store.value.tearFeed).toBe(0);
    expect(store.value.matchBrowser).toBeTrue();
  });

  it('opts into graphics only for the 58 mm USB queue, including after reloading', () => {
    const graphics = { ...usb, matchBrowser: true };
    expect(store.value.matchBrowser).toBeFalse();
    store.save(graphics);
    store.ngOnDestroy();
    store = new PrinterSettingsService();
    expect(store.value.matchBrowser).toBeTrue();
    for (const change of [{ method: 'browser' }, { paper: 80 }, { target: { type: 'network', host: 'pos', port: 9100 } }] as const) {
      store.save({ ...graphics, ...change });
      expect(store.value.matchBrowser).toBeFalse();
    }
  });

  it('asks legacy Windows profiles once and remembers an explicit browser choice only for 58 mm', () => {
    localStorage.setItem(key, JSON.stringify({ method: 'browser', paper: 58 }));
    notifyStorageChange();
    expect(store.value.keepBrowser).toBeFalse();
    store.save({ ...store.value, keepBrowser: true });
    notifyStorageChange();
    expect(store.value.keepBrowser).toBeTrue();
    store.save({ ...store.value, paper: 80 });
    expect(store.value.keepBrowser).toBeFalse();
    store.save({ ...usb, keepBrowser: true });
    expect(store.value.keepBrowser).toBeFalse();
  });

  it('reports failure and keeps the active queue when a write is blocked', () => {
    store.save(usb);
    const draft = { ...usb, tearFeed: 4 };
    const write = spyOn(Storage.prototype, 'setItem').and.throwError('Quota exceeded');
    const result = store.save(draft);
    write.and.callThrough();
    expect(result).toBeFalse();
    expect(store.value).toEqual(usb);
    expect(draft.tearFeed).toBe(4);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(usb);
  });

  it('picks up the other tab’s printer without writing back or mutating the open draft', () => {
    const draft = store.value;
    localStorage.setItem(key, JSON.stringify(usb));
    const write = spyOn(Storage.prototype, 'setItem').and.callThrough();
    notifyStorageChange();
    expect(store.value).toEqual(usb);
    expect(draft).toEqual(defaultPrinterSettings());
    expect(write).not.toHaveBeenCalled();
    localStorage.removeItem(key);
    notifyStorageChange();
    expect(store.value).toEqual(defaultPrinterSettings());
  });

  it('ignores unrelated keys, session storage, invalid data and events after teardown', () => {
    store.save(usb);
    localStorage.setItem(key, '{');
    notifyStorageChange();
    expect(store.value).toEqual(usb);
    localStorage.removeItem(key);
    notifyStorageChange(sessionStorage);
    notifyStorageChange(localStorage, 'user');
    expect(store.value).toEqual(usb);
    store.ngOnDestroy();
    notifyStorageChange();
    expect(store.value).toEqual(usb);
  });
});
