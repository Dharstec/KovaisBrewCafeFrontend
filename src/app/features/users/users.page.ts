import { Component, HostListener, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthApi } from '../../core/api/auth.api';
import { desktop } from '../../core/desktop';
import { UsersApi } from '../../core/api/users.api';
import { apiErrorMessage } from '../../core/api/api-error';
import { ToastService } from '../../core/services/toast.service';

type Tab = 'users' | 'roles';
interface Outlet {
  id: number;
  cafe_id: number;
  cafe_name: string;
  name: string;
  is_active: boolean;
}
interface Role { id: number; role_type: string; created_at: string; }
interface Staff {
  id: number;
  user_name: string;
  email: string;
  role_id: number;
  role_type: string;
  shop_id: number | null;
  shop_name: string | null;
  shop_active: boolean | null;
  is_super_admin: boolean;
  created_at: string;
}

@Component({
  standalone: true,
  selector: 'app-users-page',
  imports: [CommonModule, FormsModule, RouterLink],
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
  readonly currentShopId = this.authApi.getCurrentShopId();
  // A directory filter never changes the selected outlet.
  outletFilter: number | null = this.currentShopId;
  revokingId: number | null = null;

  get owner() { return this.users.find(u => u.is_super_admin); }
  get currentShop() { return this.shops.find(s => s.id === this.currentShopId); }
  get visibleUsers() {
    if (!this.isSuperAdmin || this.outletFilter === null) return this.users;
    return this.users.filter(u => u.is_super_admin || u.shop_id === this.outletFilter);
  }
  get hasOtherOutlets() {
    return this.shops.length > 1 || this.users.some(u => !u.is_super_admin && u.shop_id !== this.currentShopId);
  }

  /* ── Users ── */
  users: Staff[]  = [];
  usersLoading    = false;
  usersError      = '';
  shops: Outlet[] = [];
  shopsError      = '';

  showCreateForm  = false;
  createForm = { user_name: '', email: '', password: '', role_id: null as number | null, shop_id: null as number | null };
  createLoading   = false;
  createError     = '';

  editingUserId: number | null = null;
  editForm = { user_name: '', role_id: null as number | null, shop_id: null as number | null, password: '' };
  editLoading     = false;
  editError       = '';

  /* ── Reset link, shared with the user (e.g. on WhatsApp) ── */
  resetFor: Staff | null = null;
  resetLink       = '';
  resetExpires    = '';
  resetLoading    = false;
  resetError      = '';
  canShare        = typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function';

  /* ── Roles ── */
  roles: Role[]   = [];
  rolesLoading    = false;
  rolesError      = '';
  newRoleName     = '';
  roleLoading     = false;
  roleError       = '';

  ngOnInit() {
    this.loadUsers();
    this.loadShops();
    this.loadRoles();
  }

  setTab(t: Tab) {
    if (t === 'roles' && !this.isSuperAdmin) return;
    this.activeTab = t;
  }

  private canManage(u: Staff) {
    return !u.is_super_admin && u.id !== this.currentUserId &&
      (this.isSuperAdmin || (u.shop_id === this.currentShopId && u.role_type !== 'Admin'));
  }

  /* ══ USERS ══════════════════════════════════════════════ */
  loadUsers() {
    this.usersLoading = true;
    this.usersError = '';
    this.usersApi.getUsers().subscribe({
      next: res => {
        const rows: Staff[] = res.data || [];
        this.users = this.isSuperAdmin ? rows : rows.filter(u => this.canManage(u));
        this.usersLoading = false;
      },
      error: err => {
        this.usersLoading = false;
        this.usersError = apiErrorMessage(err, 'Could not load staff.');
      }
    });
  }

  loadShops() {
    this.shopsError = '';
    this.authApi.getShops().subscribe({
      next: res => {
        const shops: Outlet[] = res.data || [];
        const selected = shops.find(s => s.id === this.currentShopId && s.is_active);
        if (!selected) {
          this.shops = [];
          this.shopsError = 'This outlet is unavailable. Choose an active outlet or sign in again.';
          return;
        }
        this.shops = this.isSuperAdmin
          ? shops.filter(s => s.is_active && s.cafe_id === selected.cafe_id)
          : [selected];
      },
      error: err => { this.shopsError = apiErrorMessage(err, 'Could not load outlets.'); }
    });
  }

  private assignmentError(form: { role_id: number | null; shop_id: number | null }) {
    if (!this.roles.some(r => r.id === form.role_id)) return 'Select an available role.';
    if (!this.shops.some(s => s.id === form.shop_id)) return 'Select an active outlet.';
    return '';
  }

  toggleCreate() {
    if (this.createLoading || this.editingUserId !== null) return;
    this.showCreateForm = !this.showCreateForm;
    this.createError = '';
    this.createForm = { user_name: '', email: '', password: '', role_id: null, shop_id: this.outletFilter ?? this.currentShopId };
  }

  submitCreate() {
    if (this.createLoading || !this.showCreateForm) return;
    if (!this.createForm.user_name.trim())   { this.createError = 'Username required'; return; }
    if (!this.createForm.email.trim())        { this.createError = 'Email required'; return; }
    if (!this.createForm.password.trim())     { this.createError = 'Password required'; return; }
    this.createError = this.assignmentError(this.createForm);
    if (this.createError) return;

    this.createLoading = true;
    const payload = {
      user_name: this.createForm.user_name.trim(),
      email:     this.createForm.email.trim(),
      password:  this.createForm.password,
      role_id:   Number(this.createForm.role_id),
      shop_id:   Number(this.createForm.shop_id)
    };

    this.usersApi.createUser(payload).subscribe({
      next: () => {
        this.createLoading = false;
        this.showCreateForm = false;
        this.createForm.password = '';
        if (this.outletFilter !== null) this.outletFilter = payload.shop_id;
        this.toast.success('User created');
        this.loadUsers();
      },
      error: err => {
        this.createLoading = false;
        this.createError   = err.error?.message || 'Failed to create user';
      }
    });
  }

  revokeSessions(u: Staff) {
    if (!this.isSuperAdmin || !this.canManage(u) || this.revokingId !== null) return;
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

  startEdit(u: Staff) {
    if (!this.canManage(u) || this.showCreateForm || this.editingUserId !== null) return;
    this.editingUserId = u.id;
    this.editForm = {
      user_name: u.user_name || '',
      role_id:   u.role_id   || null,
      shop_id:   this.shops.some(s => s.id === u.shop_id) ? u.shop_id : null,
      password:  ''
    };
    this.editError = '';
  }

  cancelEdit() {
    this.editingUserId = null;
    this.editForm.password = '';
  }

  submitEdit(u: Staff) {
    if (this.editLoading || !this.canManage(u) || this.editingUserId !== u.id) return;
    if (!this.editForm.user_name.trim()) { this.editError = 'Username required'; return; }
    this.editError = this.assignmentError(this.editForm);
    if (this.editError) return;

    this.editLoading = true;
    const payload = {
      user_name: this.editForm.user_name.trim(),
      role_id:   Number(this.editForm.role_id),
      shop_id:   Number(this.editForm.shop_id),
      ...(this.editForm.password ? { password: this.editForm.password } : {})
    };

    this.usersApi.updateUser(u.id, payload).subscribe({
      next: () => {
        this.editLoading = false;
        this.cancelEdit();
        if (this.outletFilter !== null) this.outletFilter = payload.shop_id;
        this.toast.success('User updated');
        this.loadUsers();
      },
      error: err => {
        this.editLoading = false;
        this.editError = err.error?.message || 'Failed to update';
      }
    });
  }

  deleteUser(u: Staff) {
    if (!this.canManage(u)) return;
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
  makeResetLink(u: Staff) {
    if (!this.canManage(u)) return;
    this.resetFor     = u;
    this.resetLink    = '';
    this.resetError   = '';
    this.resetLoading = true;
    this.usersApi.createResetLink(u.id).subscribe({
      next: res => {
        if (this.resetFor !== u) return;
        this.resetLoading = false;
        const base = desktop ? 'https://kovaisbrewcafe.com' : window.location.origin;
        this.resetLink    = `${base}/reset-password?token=${encodeURIComponent(res.data.token)}`;
        this.resetExpires = new Date(res.data.expires_at).toLocaleString('en-IN', {
          day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
        });
      },
      error: err => {
        if (this.resetFor !== u) return;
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
    this.rolesError = '';
    this.usersApi.getRoles().subscribe({
      next: res => {
        const roles: Role[] = res.data || [];
        this.roles = this.isSuperAdmin ? roles : roles.filter(r => r.role_type !== 'Admin');
        this.rolesLoading = false;
      },
      error: err => {
        this.rolesLoading = false;
        this.rolesError = apiErrorMessage(err, 'Could not load roles.');
      }
    });
  }

  submitCreateRole() {
    if (!this.isSuperAdmin || this.roleLoading) return;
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
