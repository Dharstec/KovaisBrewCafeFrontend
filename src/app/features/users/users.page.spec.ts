import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthApi } from '../../core/api/auth.api';
import { UsersPage } from './users.page';

describe('Owner access in Users & roles', () => {
  let http: HttpTestingController;
  let auth: AuthApi;
  const west = { id: 5, name: 'West', cafe_id: 9, cafe_name: 'River Café', is_active: true };
  const east = { ...west, id: 7, name: 'East' };
  const closed = { ...west, id: 8, name: 'Old Market', is_active: false };
  const otherCafe = { ...west, id: 10, name: 'Hill', cafe_id: 15 };
  const owner = {
    id: 1, email: 'owner@example.test', user_name: 'Owner', role_id: 2, role_type: 'Admin', is_super_admin: true,
    shop_id: null, shop_name: null, shop_active: null, created_at: '2026-12-10'
  };
  const admin = {
    ...owner, id: 2, email: 'manager@example.test', user_name: 'Manager', is_super_admin: false,
    shop_id: west.id, shop_name: west.name, shop_active: true
  };
  const cashier = { ...admin, id: 3, user_name: 'Vijay', email: 'vijay@example.test', role_id: 3, role_type: 'User' };
  const otherStaff = { ...cashier, id: 4, user_name: 'Ravi', email: 'ravi@example.test', shop_id: east.id, shop_name: east.name };
  const disabled = { ...cashier, id: 5, user_name: 'Ram', email: 'ram@example.test', shop_id: closed.id, shop_name: closed.name, shop_active: false };
  const staff = [owner, admin, cashier, otherStaff, disabled];
  const newUser = { user_name: 'Sam', email: 'sam@example.test', password: 'test-pass', role_id: cashier.role_id };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [UsersPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthApi);
  });

  afterEach(() => http.verify());

  function render(user: typeof admin | typeof owner, outlets = [west, east, closed, otherCafe]) {
    spyOn(auth, 'getUser').and.returnValue(user);
    spyOn(auth, 'getCurrentShopId').and.returnValue(west.id);
    const fixture = TestBed.createComponent(UsersPage);
    fixture.detectChanges();
    // Even if a stale API response includes extra users, outlets or roles, keep the UI scoped.
    http.expectOne(req => req.url.endsWith('/users')).flush({ data: staff });
    http.expectOne(req => req.url.endsWith('/shops')).flush({ data: outlets });
    http.expectOne(req => req.url.endsWith('/roles')).flush({ data: [{ id: 2, role_type: 'Admin' }, { id: 3, role_type: 'User' }] });
    fixture.detectChanges();
    return fixture;
  }

  it('keeps the protected owner out of the POS menu and confirms before revoking access', () => {
    const fixture = render(owner);
    expect(auth.getMenu()).toEqual({});
    const rows = fixture.nativeElement.querySelectorAll('.up-row');
    expect(rows[0].textContent).toContain('Super Admin');
    expect(rows[0].querySelectorAll('button').length).toBe(0);
    const action = rows[1].querySelector('[aria-label*="all devices"]');
    const confirm = spyOn(window, 'confirm').and.returnValue(false);
    action.click();
    http.expectNone(req => req.url.endsWith('/revoke-sessions'));
    confirm.and.returnValue(true);
    action.click();
    const req = http.expectOne(req => req.url.endsWith('/users/2/revoke-sessions'));
    expect(req.request.method).toBe('POST');
    req.flush({ status: 'success', message: 'Sessions revoked' });
    expect(fixture.componentInstance.revokingId).toBeNull();
  });

  it('shows only local staff to outlet admins and hides owner controls', () => {
    const fixture = render(admin);
    const page = fixture.nativeElement;
    const c = fixture.componentInstance;
    expect(page.querySelector('.up-tabs')).toBeNull();
    expect(page.querySelector('.up-filter')).toBeNull();
    expect(page.textContent).toContain(west.name);
    expect(c.users).toEqual([cashier]);
    expect(c.shops).toEqual([west]);
    expect(c.roles.map(r => r.id)).toEqual([cashier.role_id]);
    expect(page.querySelector('[aria-label*="all devices"]')).toBeNull();
    expect(auth.getMenu().Billing).toBeUndefined();
    c.setTab('roles');
    c.newRoleName = 'Supervisor';
    c.submitCreateRole();
    expect(c.activeTab).toBe('users');
    const confirm = spyOn(window, 'confirm');
    for (const u of [owner, admin, otherStaff]) {
      c.startEdit(u);
      c.makeResetLink(u);
      c.deleteUser(u);
      c.revokeSessions(u);
    }
    expect(confirm).not.toHaveBeenCalled();
    expect(c.editingUserId).toBeNull();
    expect(c.resetFor).toBeNull();
  });

  it('creates outlet staff with one fixed shop and rejects an extra role or outlet', () => {
    const fixture = render(admin);
    const c = fixture.componentInstance;
    c.toggleCreate();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#new-outlet')).toBeNull();
    expect(c.createForm.shop_id).toBe(west.id);
    Object.assign(c.createForm, newUser, { role_id: admin.role_id });
    c.submitCreate();
    expect(c.createError).toContain('role');
    c.createForm.role_id = cashier.role_id;
    c.createForm.shop_id = east.id;
    c.submitCreate();
    expect(c.createError).toContain('outlet');
    http.expectNone(req => req.method === 'POST');
    c.createForm.shop_id = west.id;
    c.submitCreate();
    const create = http.expectOne(req => req.url.endsWith('/create'));
    expect(create.request.body).toEqual({ ...newUser, shop_id: west.id });
    create.flush({});
    http.expectOne(req => req.url.endsWith('/users')).flush({ data: [cashier] });
    expect(c.createForm.password).toBe('');
  });

  it('prevents an outlet admin changing staff to Admin or another outlet during an edit', () => {
    const fixture = render(admin);
    const c = fixture.componentInstance;
    c.startEdit(cashier);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#edit-outlet')).toBeNull();
    c.editForm.role_id = admin.role_id;
    c.submitEdit(cashier);
    expect(c.editError).toContain('role');
    c.editForm.role_id = cashier.role_id;
    c.editForm.shop_id = east.id;
    c.submitEdit(cashier);
    expect(c.editError).toContain('outlet');
    http.expectNone(req => req.method === 'PUT');
    c.editForm.shop_id = west.id;
    c.submitEdit(cashier);
    const edit = http.expectOne(req => req.url.endsWith('/users/3'));
    expect(edit.request.body).toEqual({ user_name: cashier.user_name, role_id: cashier.role_id, shop_id: west.id });
    edit.flush({});
    http.expectOne(req => req.url.endsWith('/users')).flush({ data: [cashier] });
  });

  it('lets the owner create an outlet admin in an active outlet of this café only', () => {
    const fixture = render(owner);
    const c = fixture.componentInstance;
    expect(c.visibleUsers).toEqual([owner, admin, cashier]);
    expect(c.shops).toEqual([west, east]);
    c.toggleCreate();
    expect(c.createForm.shop_id).toBe(west.id);
    Object.assign(c.createForm, newUser, { role_id: admin.role_id });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#new-outlet').options.length).toBe(2);
    for (const invalid of [null, closed.id, otherCafe.id]) {
      c.createForm.shop_id = invalid;
      c.submitCreate();
      expect(c.createError).toContain('outlet');
    }
    http.expectNone(req => req.method === 'POST');
    c.createForm.shop_id = east.id;
    c.submitCreate();
    const req = http.expectOne(req => req.url.endsWith('/create'));
    expect(req.request.body).toEqual({ ...newUser, role_id: admin.role_id, shop_id: east.id });
    req.flush({});
    http.expectOne(req => req.url.endsWith('/users')).flush({ data: staff });
    expect(c.outletFilter).toBe(east.id);
    expect(c.currentShopId).toBe(west.id);
  });

  it('allows the owner to move an outlet admin without granting all-outlet access', () => {
    const fixture = render(owner);
    const c = fixture.componentInstance;
    c.startEdit(admin);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#edit-outlet')).toBeTruthy();
    expect(c.editForm.shop_id).toBe(west.id);
    c.editForm.shop_id = east.id;
    c.submitEdit(admin);
    const req = http.expectOne(req => req.url.endsWith('/users/2'));
    expect(req.request.body).toEqual({ user_name: admin.user_name, role_id: admin.role_id, shop_id: east.id });
    req.flush({});
    http.expectOne(req => req.url.endsWith('/users')).flush({ data: [] });
  });

  it('flags disabled outlet staff for the owner and requires an explicit new assignment', () => {
    const fixture = render(owner, [west]);
    const c = fixture.componentInstance;
    expect(fixture.nativeElement.querySelector('.up-filter select')).toBeTruthy();
    c.outletFilter = null;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.up-disabled').textContent).toContain('Disabled');
    c.startEdit(disabled);
    expect(c.editForm.shop_id).toBeNull();
    c.submitEdit(disabled);
    expect(c.editError).toContain('outlet');
    http.expectNone(req => req.method === 'PUT');
    c.editForm.shop_id = west.id;
    c.submitEdit(disabled);
    const req = http.expectOne(req => req.url.endsWith('/users/5'));
    expect(req.request.body.shop_id).toBe(west.id);
    req.flush({});
    http.expectOne(req => req.url.endsWith('/users')).flush({ data: [] });
  });

  it('keeps the role editor for the owner and rejects the reserved Super Admin name', () => {
    const c = render(owner).componentInstance;
    c.setTab('roles');
    expect(c.activeTab).toBe('roles');
    c.newRoleName = 'Super Admin';
    c.submitCreateRole();
    expect(c.roleError).toContain('reserved');
    c.newRoleName = 'Supervisor';
    c.submitCreateRole();
    const req = http.expectOne(req => req.url.endsWith('/roles'));
    expect(req.request.body).toEqual({ role_type: 'Supervisor' });
    req.flush({ data: { id: 5, role_type: 'Supervisor' } });
    expect(c.roles.map(r => r.id)).toContain(5);
  });

  it('requires both the Admin role and the protected account flag', () => {
    const profile = spyOn(auth, 'getUser').and.returnValue({ ...owner, role_type: 'User' });
    expect(auth.isSuperAdmin()).toBeFalse();
    profile.and.returnValue({ ...owner, is_super_admin: 'false' });
    expect(auth.isSuperAdmin()).toBeFalse();
  });
});
