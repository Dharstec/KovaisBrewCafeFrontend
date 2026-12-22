import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { environment } from '../../../environments/environment';

/** What a signed-in session keeps in localStorage. Signing out removes only
 *  these keys, so device settings (printer, paper size) survive a logout. */
export const SESSION_KEYS = ['token', 'user', 'shop_id', 'kb_receipt_shop_v1'] as const;

export function sessionContext() {
  const read = (key: string) => typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  return { token: read('token'), shopId: read('shop_id'), user: read('user') };
}

export function clearSession(): void {
  if (typeof localStorage === 'undefined') return;
  for (const key of SESSION_KEYS) localStorage.removeItem(key);
}

export interface LoginResponse {
  accessToken: string;
  user_data: {
    id?: number;
    user_id?: number;
    is_super_admin?: boolean;
    cafe_id?: number;
    cafe_name?: string;
    default_shop_id?: number | null;
    user_name: string;
    email: string;
    role_type: string;
    shop_id: number | null;
    menu?: { side_menu?: Record<string, boolean> };
  };
}

@Injectable({ providedIn: 'root' })
export class AuthApi {

  private platformId = inject(PLATFORM_ID);
  private http = inject(HttpClient);
  private tabSnapshot = sessionContext();
  private readonly shopChanges = new Subject<void>();
  readonly shopsChanged = this.shopChanges.asObservable();
  private outletUnavailable = false;

  notifyShopsChanged() { this.shopChanges.next(); }

  // Never auto-switch a till with an open order when its outlet is disabled.
  setOutletUnavailable(unavailable: boolean) {
    this.outletUnavailable = unavailable;
    if (unavailable && typeof localStorage !== 'undefined') localStorage.removeItem('kb_receipt_shop_v1');
  }

  hasOutlet(): boolean {
    return !this.outletUnavailable && this.getCurrentShopId() > 0;
  }

  isCurrentSession(expected = this.tabSnapshot): boolean {
    const actual = sessionContext();
    return (['token', 'shopId', 'user'] as const).every(key =>
      actual[key] === expected[key] && expected[key] === this.tabSnapshot[key]);
  }

  /* ---------- LOGIN: username (or email) + password, every role ---------- */
  login(payload: { login: string; password: string }) {
    return this.http.post<{ status: string; data: LoginResponse }>(`${environment.apiUrl}/login`, payload);
  }

  /** Change your own password. The server signs out your other sessions
   *  and returns a fresh token for this one. */
  changePassword(currentPassword: string, newPassword: string) {
    return this.http.post<{ message: string; accessToken: string }>(
      `${environment.apiUrl}/me/password`,
      { current_password: currentPassword, new_password: newPassword }
    );
  }

  /* ---------- PASSWORD RESET (no sign-in needed) ---------- */

  /** E-mails a one-time reset link to the account's address. The answer
   *  is the same whether or not the account exists. */
  forgotPassword(login: string) {
    return this.http.post<{ status: string; message: string }>(
      `${environment.apiUrl}/password/forgot`, { login });
  }

  /** Who a reset link is for; a 410 with a RESET_LINK_* code if it cannot be used. */
  checkResetLink(token: string) {
    return this.http.post<{ status: string; data: { user_name: string; expires_at: string } }>(
      `${environment.apiUrl}/password/reset/check`, { token });
  }

  /** Sets the new password with the link. Signs that user out everywhere. */
  resetPassword(token: string, password: string) {
    return this.http.post<{ status: string; message: string; data: { user_name: string } }>(
      `${environment.apiUrl}/password/reset`, { token, password });
  }

  getShops() {
    return this.http.get<any>(`${environment.apiUrl}/shops`);
  }

  /* ---------- SESSION ---------- */
  saveSession(data: LoginResponse) {
    if (isPlatformBrowser(this.platformId)) {
      localStorage.setItem('token', data.accessToken);
      localStorage.setItem('user', JSON.stringify(data.user_data));
      const shopId = data.user_data.shop_id ?? data.user_data.default_shop_id ?? 0;
      this.outletUnavailable = false;
      localStorage.removeItem('kb_receipt_shop_v1');
      localStorage.setItem('shop_id', String(shopId));
      this.tabSnapshot = sessionContext();
    }
  }

  /** Replace the token (after a password change) without touching the rest. */
  updateToken(token: string) {
    if (isPlatformBrowser(this.platformId) && token) {
      localStorage.setItem('token', token);
      this.tabSnapshot = sessionContext();
    }
  }

  getCurrentShopId(): number {
    if (!isPlatformBrowser(this.platformId)) return 0;
    const user = this.getUser();
    if (user?.shop_id) return Number(user.shop_id);
    const stored = localStorage.getItem('shop_id');
    return stored ? Number(stored) : (user?.default_shop_id || 0);
  }

  setCurrentShopId(shopId: number, cafe?: { id: number; name: string }) {
    if (isPlatformBrowser(this.platformId) && this.isSuperAdmin() && this.isCurrentSession() &&
        Number.isSafeInteger(shopId) && shopId > 0) {
      this.outletUnavailable = false;
      if (cafe) {
        localStorage.setItem('user', JSON.stringify({ ...this.getUser(), cafe_id: cafe.id, cafe_name: cafe.name }));
      }
      localStorage.removeItem('kb_receipt_shop_v1');
      localStorage.setItem('shop_id', String(shopId));
      this.tabSnapshot = sessionContext();
    }
  }

  isLoggedIn(): boolean {
    if (!isPlatformBrowser(this.platformId)) return false;
    return !!localStorage.getItem('token');
  }

  getUser() {
    if (!isPlatformBrowser(this.platformId)) return null;
    const u = localStorage.getItem('user');
    if (!u) return null;
    try { return JSON.parse(u); } catch { return null; }
  }

  getRole(): string {
    return this.getUser()?.role_type || '';
  }

  isAdmin(): boolean {
    return this.getRole() === 'Admin';
  }

  isSuperAdmin(): boolean {
    const user = this.getUser();
    return user?.role_type === 'Admin' && user.is_super_admin === true;
  }

  isManager(): boolean {
    return this.getRole() === 'Manager';
  }

  isManagerOrAdmin(): boolean {
    return this.isAdmin() || this.isManager();
  }

  getMenu() {
    const menu = this.getUser()?.menu?.side_menu || {};
    return this.isSuperAdmin()
      ? { ...menu, Billing: true, Material: true, Dashboard: true, User: true, Customer: true }
      : menu;
  }

  logout() {
    if (isPlatformBrowser(this.platformId)) {
      clearSession();
      this.tabSnapshot = sessionContext();
    }
  }
}
