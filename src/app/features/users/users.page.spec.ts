import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthApi } from '../../core/api/auth.api';
import { UsersPage } from './users.page';

describe('Owner access in Users & roles', () => {
  let http: HttpTestingController;
  let auth: AuthApi;
  const owner = { id: 1, email: 'owner@example.test', user_name: 'Owner', role_id: 2, role_type: 'Admin', is_super_admin: true };
  const admin = { id: 2, email: 'manager@example.test', user_name: 'Manager', role_id: 2, role_type: 'Admin' };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [UsersPage],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthApi);
  });

  afterEach(() => http.verify());

  function render(user: typeof admin) {
    spyOn(auth, 'getUser').and.returnValue(user);
    const fixture = TestBed.createComponent(UsersPage);
    fixture.detectChanges();
    http.expectOne(req => req.url.endsWith('/users')).flush({ data: [owner, admin] });
    http.expectOne(req => req.url.endsWith('/shops')).flush({ data: [] });
    http.expectOne(req => req.url.endsWith('/roles')).flush({ data: [{ id: 2, role_type: 'Admin' }] });
    fixture.detectChanges();
    return fixture;
  }

  it('gives the protected owner all menu options and confirms before revoking access', () => {
    const fixture = render(owner);
    expect(auth.getMenu().Billing).toBeTrue();
    expect(auth.getMenu().Material).toBeTrue();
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

  it('hides owner actions and protects the owner row from ordinary administrators', () => {
    const fixture = render(admin);
    const page = fixture.nativeElement;
    expect(page.querySelector('.up-protected')).toBeTruthy();
    expect(page.querySelector('.up-row button')).toBe(page.querySelectorAll('.up-row')[1].querySelector('button'));
    expect(page.querySelector('[aria-label*="all devices"]')).toBeNull();
    expect(auth.getMenu().Billing).toBeUndefined();
    fixture.componentInstance.newRoleName = 'Super Admin';
    fixture.componentInstance.submitCreateRole();
    expect(fixture.componentInstance.roleError).toContain('reserved');
  });

  it('requires both the Admin role and the protected account flag', () => {
    const profile = spyOn(auth, 'getUser').and.returnValue({ ...owner, role_type: 'User' });
    expect(auth.isSuperAdmin()).toBeFalse();
    profile.and.returnValue({ ...owner, is_super_admin: 'false' });
    expect(auth.isSuperAdmin()).toBeFalse();
  });
});
