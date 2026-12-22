import { Component, Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { LoginPage } from './login.page';
import { ForgotPasswordPage } from './forgot-password.page';
import { ResetPasswordPage } from './reset-password.page';
import { UsersPage } from '../users/users.page';
import { ToastService } from '../../core/services/toast.service';

/* Password reset: "Forgot password?", the page a reset link opens, and the
   admin's "Reset link" in Users & Roles. No server: answers are mocked. */

@Component({ standalone: true, template: '' })
class BlankPage {}

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE'; // 43 chars, like the server's
const KEYS = ['user', 'token', 'shop_id'];

describe('Password reset pages', () => {
  let http: HttpTestingController;
  let query: Record<string, string>;
  const saved: Record<string, string | null> = {};

  beforeEach(() => {
    for (const k of KEYS) { saved[k] = localStorage.getItem(k); localStorage.removeItem(k); }
    query = { token: TOKEN };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: BlankPage }]),
        provideLocationMocks(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useFactory: () => ({ snapshot: { queryParamMap: convertToParamMap(query) } }) },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    for (const k of KEYS) {
      if (saved[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, saved[k]!);
    }
  });

  function render<T>(type: Type<T>) {
    const f: ComponentFixture<T> = TestBed.createComponent(type);
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement, c: f.componentInstance };
  }
  const apiPath = (url: string) => url.replace(/^https?:\/\/[^/]+\/api/, '');

  it('sign-in links to "Forgot password?" and shows the note after a reset', () => {
    const router = TestBed.inject(Router);
    spyOn(router, 'getCurrentNavigation').and.returnValue(
      { extras: { state: { login: 'cashier', notice: 'Password changed. Sign in with your new password.' } } } as any);
    const { el, c } = render(LoginPage);
    expect(el.querySelector('a.forgot-link')?.getAttribute('href')).toBe('/forgot-password');
    expect(el.querySelector('.alert-ok')?.textContent).toContain('Password changed');
    expect(c.form.login).toBe('cashier');
  });

  it('forgot password: sends the request and shows the same answer for any account', () => {
    const { f, el, c } = render(ForgotPasswordPage);
    c.submit();
    expect(c.error).toContain('username or email');

    c.login = '  Cashier@Test.Local ';
    c.submit();
    const req = http.expectOne(r => r.method === 'POST' && apiPath(r.url) === '/password/forgot');
    expect(req.request.body).toEqual({ login: 'Cashier@Test.Local' });
    req.flush({ status: 'success', message: 'If that account has an email address, a reset link is on its way.' });
    f.detectChanges();
    expect(el.textContent).toContain('Check your email');
    expect(el.textContent).toContain('a reset link is on its way');
  });

  it('forgot password: says to ask an admin when e-mail is not set up', () => {
    const { f, el, c } = render(ForgotPasswordPage);
    c.login = 'owner';
    c.submit();
    http.expectOne(r => apiPath(r.url) === '/password/forgot').flush(
      { success: false, code: 'EMAIL_RESET_OFF', message: 'Reset by email is not set up. Ask an admin for a reset link.' },
      { status: 503, statusText: 'Service Unavailable' });
    f.detectChanges();
    expect(c.emailOff).toBeTrue();
    expect(el.textContent).toContain('Reset by email is not set up');
    expect(el.textContent).toContain('Users & Roles');
  });

  it('reset link: checks it, hides the token, sets the password and signs this device out', () => {
    localStorage.setItem('token', 'old-session');
    localStorage.setItem('user', JSON.stringify({ user_name: 'cashier', role_type: 'User' }));
    const replace = spyOn(TestBed.inject(Location), 'replaceState').and.callThrough();

    const { f, el, c } = render(ResetPasswordPage);
    expect(replace).toHaveBeenCalledWith('/reset-password');
    const check = http.expectOne(r => apiPath(r.url) === '/password/reset/check');
    expect(check.request.body).toEqual({ token: TOKEN });
    check.flush({ status: 'success', data: { user_name: 'cashier', expires_at: '2026-12-20T10:30:00Z' } });
    f.detectChanges();
    expect(c.step).toBe('ready');
    expect(el.textContent).toContain('cashier');

    c.password = 'short';
    c.submit();
    expect(c.error).toContain('at least 8');
    c.password = 'Fresh-Passw0rd';
    c.confirm = 'Fresh-Passw0rd!';
    c.submit();
    expect(c.error).toContain('do not match');

    c.confirm = 'Fresh-Passw0rd';
    c.submit();
    const reset = http.expectOne(r => apiPath(r.url) === '/password/reset');
    expect(reset.request.body).toEqual({ token: TOKEN, password: 'Fresh-Passw0rd' });
    reset.flush({ status: 'success', message: 'Password changed.', data: { user_name: 'cashier' } });
    f.detectChanges();
    expect(c.step).toBe('done');
    expect(el.textContent).toContain('Password changed');
    expect(localStorage.getItem('token')).toBeNull();   // the old session on this device ended

    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    c.signIn();
    expect(navigate).toHaveBeenCalledWith(['/login'], jasmine.objectContaining({
      state: jasmine.objectContaining({ login: 'cashier' }) }));
  });

  it('reset link: an expired link explains itself and offers a new one', () => {
    const { f, el, c } = render(ResetPasswordPage);
    http.expectOne(r => apiPath(r.url) === '/password/reset/check').flush(
      { success: false, code: 'RESET_LINK_EXPIRED', message: 'This reset link has expired. Ask for a new one.' },
      { status: 410, statusText: 'Gone' });
    f.detectChanges();
    expect(c.step).toBe('invalid');
    expect(el.textContent).toContain('has expired');
    expect(el.querySelector('a.submit-btn')?.getAttribute('href')).toBe('/forgot-password');
  });

  it('reset link: without a token nothing is sent', () => {
    query = {};
    const { c } = render(ResetPasswordPage);
    expect(c.step).toBe('invalid');
    http.expectNone(() => true);
  });

  it('users page: an admin makes a reset link to copy or share', async () => {
    localStorage.setItem('token', 'test');
    localStorage.setItem('user', JSON.stringify({ id: 1, user_name: 'Admin', role_type: 'Admin', shop_id: 1 }));
    const { f, el, c } = render(UsersPage);
    http.expectOne(r => apiPath(r.url) === '/users').flush({ status: 'success', data: [
      { id: 1, user_name: 'Admin', email: 'admin@test.local', role_id: 2, role_type: 'Admin', shop_id: null, created_at: '2026-12-01' },
      { id: 2, user_name: 'cashier', email: 'cashier@test.local', role_id: 1, role_type: 'User', shop_id: 1, shop_name: 'Shop 1', created_at: '2026-12-01' },
    ] });
    http.expectOne(r => apiPath(r.url) === '/shops').flush({ status: 'success', data: [{ id: 1, name: 'Shop 1', is_active: true }] });
    http.expectOne(r => apiPath(r.url) === '/roles').flush({ status: 'success', data: [{ id: 1, role_type: 'User' }, { id: 2, role_type: 'Admin' }] });
    f.detectChanges();

    const buttons = Array.from(el.querySelectorAll('button')).filter(b => b.textContent?.trim() === 'Reset link');
    expect(buttons.length).toBe(1);
    buttons[0].click();
    const made = http.expectOne(r => r.method === 'POST' && apiPath(r.url) === '/users/2/reset-link');
    made.flush({ status: 'success', data: { token: TOKEN, expires_at: '2026-12-21T10:00:00Z', user_name: 'cashier' } });
    f.detectChanges();

    expect(c.resetLink).toBe(`${window.location.origin}/reset-password?token=${TOKEN}`);
    expect(el.querySelector('.up-modal')?.textContent).toContain('Reset link for cashier');
    expect((el.querySelector('.up-link-input') as HTMLInputElement).value).toBe(c.resetLink);
    expect(c.resetMessage).toContain(c.resetLink);

    const write = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    const toast = spyOn(TestBed.inject(ToastService), 'success');
    await c.copyResetLink();
    expect(write).toHaveBeenCalledWith(c.resetLink);
    expect(toast).toHaveBeenCalled();

    c.closeReset();
    f.detectChanges();
    expect(el.querySelector('.up-modal')).toBeNull();
  });
});
