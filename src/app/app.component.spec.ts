import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AppComponent } from './app.component';
import { BillingStore } from './core/state/billing.store';

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('creates the app shell with the receipt print host', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
    expect((fixture.nativeElement as HTMLElement).querySelector('app-print-host')).not.toBeNull();
  });

  it('discards a stale tab’s order and pending print before reloading the new session', () => {
    const app = TestBed.createComponent(AppComponent).componentInstance;
    const cart = TestBed.inject(BillingStore);
    cart.add({ id: 1, name: 'Coffee', price: 60 });
    cart.setCustomerName('Table 4');
    const cancel = spyOn(app.printer, 'finishPrinterChoice');
    const current = spyOn(app.auth, 'isCurrentSession').and.returnValue(true);
    const reload = jasmine.createSpy('reload');
    const view = spyOnProperty(document, 'defaultView').and.returnValue({ location: { reload } } as unknown as Window & typeof globalThis);
    app.checkSession(new StorageEvent('storage', { key: 'user' }));
    current.and.returnValue(false);
    app.checkSession(new StorageEvent('storage', { key: 'kb_receipt_shop_v1' }));
    expect(cart.getItems().length).toBe(1);
    expect(reload).not.toHaveBeenCalled();
    app.checkSession(new StorageEvent('storage', { key: 'shop_id' }));
    view.and.callThrough();
    expect(cart.getItems()).toEqual([]);
    expect(cart.getCustomerName()).toBe('');
    expect(cancel).toHaveBeenCalledOnceWith('cancel');
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
