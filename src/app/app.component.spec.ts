import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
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

  it('shows only platform navigation and never loads the till for a Super Admin', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const auth = fixture.componentInstance.auth;
    spyOn(auth, 'isLoggedIn').and.returnValue(true);
    spyOn(auth, 'getUser').and.returnValue({
      user_name: 'Owner', role_type: 'Admin', is_super_admin: true, shop_id: 12
    });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('app-platform-header')).toBeTruthy();
    expect(root.querySelector('app-topbar, app-print-host, app-receipt-choice')).toBeNull();
    root.querySelector<HTMLButtonElement>('.profile-trigger')!.click();
    fixture.detectChanges();
    const links = Array.from(root.querySelectorAll('a'), a => a.getAttribute('href'));
    expect([...new Set(links)]).toEqual(['/cafes', '/account']);
    expect(root.textContent).toContain('Sign out');
    expect(root.textContent).not.toMatch(/billing|printer|sales|switch outlet|navigation layout/i);
    TestBed.inject(HttpTestingController).verify();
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
