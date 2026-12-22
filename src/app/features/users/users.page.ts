import { Component, HostListener, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthApi } from '../../core/api/auth.api';
import { desktop } from '../../core/desktop';
import { UsersApi } from '../../core/api/users.api';
import { ToastService } from '../../core/services/toast.service';

type Tab = 'users' | 'roles';

@Component({
  standalone: true,
  selector: 'app-users-page',
  imports: [CommonModule, FormsModule],
  templateUrl: './users.page.html',
  styleUrls: ['./users.page.scss']
})
export class UsersPage implements OnInit {
  private usersApi = inject(UsersApi);
  private authApi  = inject(AuthApi);
  private toast    = inject(ToastService);

  activeTab: Tab = 'users';
  readonly currentUserId = this.authApi.getUser()?.id ?? this.authApi.getUser()?.user_id;
  readonly isSuperAdmin = this.authApi.isSuperAdmin();
  revokingId: number | null = null;

  get owner() { return this.users.find(u => u.is_super_admin); }

  /* ── Users ── */
  users: any[]    = [];
  usersLoading    = false;
  shops: any[]    = [];

  showCreateForm  = false;
  createForm = { user_name: '', email: '', password: '', role_id: null as number | null, shop_id: null as number | null };
  createLoading   = false;
  createError     = '';

  editingUserId: number | null = null;
  editForm = { user_name: '', role_id: null as number | null, shop_id: null as number | null, password: '' };
  editLoading     = false;
  editError       = '';

  /* ── Reset link, shared with the user (e.g. on WhatsApp) ── */
  resetFor: any   = null;   // the user the dialog is about
  resetLink       = '';
  resetExpires    = '';
  resetLoading    = false;
  resetError      = '';
  canShare        = typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function';

  /* ── Roles ── */
  roles: any[]    = [];
  rolesLoading    = false;
  newRoleName     = '';
  roleLoading     = false;
  roleError       = '';

  ngOnInit() {
    this.loadUsers();
    this.loadShops();
    this.loadRoles();
  }

  setTab(t: Tab) { this.activeTab = t; }

  /* ══ USERS ══════════════════════════════════════════════ */
  loadUsers() {
    this.usersLoading = true;
    this.usersApi.getUsers().subscribe({
      next: res => { this.users = res.data || []; this.usersLoading = false; },
      error: () => { this.usersLoading = false; this.toast.error('Failed to load users'); }
    });
  }

  loadShops() {
    this.authApi.getShops().subscribe({
      next: res => {
        const shops = res.data || [];
        const selected = shops.find((s: any) => s.id === this.authApi.getCurrentShopId());
        this.shops = shops.filter((s: any) => s.cafe_id === selected?.cafe_id);
      }
    });
  }

  roleLabel(id: number | null): string {
    return this.roles.find(r => r.id === id)?.role_type || '—';
  }

  isAdminRole(role_id: number | null): boolean {
    return this.roles.find(r => r.id === Number(role_id))?.role_type === 'Admin';
  }

  toggleCreate() {
    this.showCreateForm = !this.showCreateForm;
    this.createError = '';
    this.createForm = { user_name: '', email: '', password: '', role_id: null, shop_id: null };
  }

  submitCreate() {
    if (!this.createForm.user_name.trim())   { this.createError = 'Username required'; return; }
    if (!this.createForm.email.trim())        { this.createError = 'Email required'; return; }
    if (!this.createForm.password.trim())     { this.createError = 'Password required'; return; }
    if (!this.createForm.role_id)             { this.createError = 'Select a role'; return; }

    this.createLoading = true;
    this.createError   = '';
    const payload: any = {
      user_name: this.createForm.user_name.trim(),
      email:     this.createForm.email.trim(),
      password:  this.createForm.password,
      role_id:   Number(this.createForm.role_id)
    };
    if (!this.isAdminRole(this.createForm.role_id) && this.createForm.shop_id) {
      payload.shop_id = Number(this.createForm.shop_id);
    }

    this.usersApi.createUser(payload).subscribe({
      next: () => {
        this.createLoading = false;
        this.showCreateForm = false;
        this.toast.success('User created');
        this.loadUsers();
      },
      error: err => {
        this.createLoading = false;
        this.createError   = err.error?.message || 'Failed to create user';
      }
    });
  }

  revokeSessions(u: any) {
    if (!this.isSuperAdmin || u.is_super_admin || u.id === this.currentUserId || this.revokingId !== null) return;
    if (!confirm(`Sign ${u.user_name} out on every device? They will need to sign in again. Unfinished work may be lost.`)) return;
    this.revokingId = u.id;
    this.usersApi.revokeSessions(u.id).subscribe({
      next: () => {
        this.revokingId = null;
        this.toast.success(`${u.user_name} must sign in again on all devices.`);
      },
      error: err => {
        this.revokingId = null;
        this.toast.error(err.error?.message || 'Could not sign out this user');
      }
    });
  }

  startEdit(u: any) {
    this.editingUserId = u.id;
    this.editForm = {
      user_name: u.user_name || '',
      role_id:   u.role_id   || null,
      shop_id:   u.shop_id   || null,
      password:  ''
    };
    this.editError = '';
  }

  cancelEdit() { this.editingUserId = null; }

  submitEdit(u: any) {
    if (!this.editForm.user_name.trim()) { this.editError = 'Username required'; return; }
    if (!this.editForm.role_id)          { this.editError = 'Select a role'; return; }

    this.editLoading = true;
    this.editError   = '';
    const payload: any = {
      user_name: this.editForm.user_name.trim(),
      role_id:   Number(this.editForm.role_id),
      shop_id:   this.isAdminRole(this.editForm.role_id) ? null : (this.editForm.shop_id ? Number(this.editForm.shop_id) : this.authApi.getCurrentShopId())
    };
    if (this.editForm.password.trim()) {
      payload.password = this.editForm.password.trim();
    }

    this.usersApi.updateUser(u.id, payload).subscribe({
      next: () => {
        this.editLoading = false;
        this.editingUserId = null;
        this.toast.success('User updated');
        this.loadUsers();
      },
      error: err => {
        this.editLoading = false;
        this.editError = err.error?.message || 'Failed to update';
      }
    });
  }

  deleteUser(u: any) {
    if (!confirm(`Delete user "${u.user_name}"?\nThis cannot be undone.`)) return;
    this.usersApi.deleteUser(u.id).subscribe({
      next: () => {
        this.users = this.users.filter(x => x.id !== u.id);
        this.toast.success('User deleted');
      },
      error: err => this.toast.error(err.error?.message || 'Delete failed')
    });
  }

  /* ══ RESET LINK ═════════════════════════════════════════ */
  makeResetLink(u: any) {
    this.resetFor     = u;
    this.resetLink    = '';
    this.resetError   = '';
    this.resetLoading = true;
    this.usersApi.createResetLink(u.id).subscribe({
      next: res => {
        this.resetLoading = false;
        const base = desktop ? 'https://kovaisbrewcafe.com' : window.location.origin;
        this.resetLink    = `${base}/reset-password?token=${encodeURIComponent(res.data.token)}`;
        this.resetExpires = new Date(res.data.expires_at).toLocaleString('en-IN', {
          day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
        });
      },
      error: err => {
        this.resetLoading = false;
        this.resetError   = err.error?.message || 'Could not make a reset link';
      }
    });
  }

  @HostListener('document:keydown.escape')
  closeReset() {
    this.resetFor  = null;
    this.resetLink = '';
  }

  get resetMessage(): string {
    return `Open this link to set a new password for ${this.resetFor?.user_name}. `
      + `It works once, until ${this.resetExpires}.\n${this.resetLink}`;
  }

  async copyResetLink(input?: HTMLInputElement) {
    try {
      await navigator.clipboard.writeText(this.resetLink);
      this.toast.success('Link copied', `Send it to ${this.resetFor?.user_name} only`);
    } catch {
      input?.select();
      this.toast.warn('Copy did not work', 'The link is selected: press Ctrl+C');
    }
  }

  async shareResetLink() {
    try {
      await (navigator as any).share({ title: 'Reset password', text: this.resetMessage });
    } catch { /* closed the share sheet */ }
  }

  /* ══ ROLES ══════════════════════════════════════════════ */
  loadRoles() {
    this.rolesLoading = true;
    this.usersApi.getRoles().subscribe({
      next: res => { this.roles = res.data || []; this.rolesLoading = false; },
      error: () => { this.rolesLoading = false; }
    });
  }

  submitCreateRole() {
    if (!this.newRoleName.trim()) { this.roleError = 'Role name required'; return; }
    if (this.newRoleName.replace(/[\s_-]+/g, '').toLowerCase() === 'superadmin') {
      this.roleError = 'Super Admin is reserved for the platform owner.';
      return;
    }
    this.roleLoading = true;
    this.roleError   = '';
    this.usersApi.createRole(this.newRoleName.trim()).subscribe({
      next: res => {
        this.roleLoading = false;
        this.newRoleName = '';
        this.roles.push(res.data);
        this.toast.success(`Role "${res.data.role_type}" created`);
      },
      error: err => {
        this.roleLoading = false;
        this.roleError   = err.error?.message || 'Failed to create role';
      }
    });
  }

  usersInRole(roleId: number): string {
    const count = this.users.filter(u => u.role_id === roleId && !u.is_super_admin).length;
    return count ? `${count} user${count > 1 ? 's' : ''}` : '—';
  }

  fmtDate(d: string) {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }
}
