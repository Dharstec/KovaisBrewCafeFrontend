import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

/** What a signed-in session keeps in localStorage. Signing out removes only
 *  these keys, so device settings (printer, paper size) survive a logout. */
export const SESSION_KEYS = ['token', 'user', 'shop_id'] as const;

export function clearSession(): void {
  if (typeof localStorage === 'undefined') return;
  for (const key of SESSION_KEYS) localStorage.removeItem(key);
}

export interface LoginResponse {
  accessToken: string;
  user_data: {
    user_id: number;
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
      // Staff: shop_id is fixed; admin (shop_id null): default to 1, can switch later
      const shopId = data.user_data?.shop_id ?? 1;
      localStorage.setItem('shop_id', String(shopId));
    }
  }

  /** Replace the token (after a password change) without touching the rest. */
  updateToken(token: string) {
    if (isPlatformBrowser(this.platformId) && token) {
      localStorage.setItem('token', token);
    }
  }

  getCurrentShopId(): number {
    if (!isPlatformBrowser(this.platformId)) return 1;
    const user = this.getUser();
    if (user?.shop_id) return Number(user.shop_id);
    const stored = localStorage.getItem('shop_id');
    return stored ? Number(stored) : 1;
  }

  setCurrentShopId(shopId: number) {
    if (isPlatformBrowser(this.platformId)) {
      localStorage.setItem('shop_id', String(shopId));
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

  isManager(): boolean {
    return this.getRole() === 'Manager';
  }

  isManagerOrAdmin(): boolean {
    return this.isAdmin() || this.isManager();
  }

  getMenu() {
    return this.getUser()?.menu?.side_menu || {};
  }

  logout() {
    if (isPlatformBrowser(this.platformId)) clearSession();
  }
}
