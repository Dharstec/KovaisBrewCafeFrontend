import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { AuthApi } from './api/auth.api';

@Component({ standalone: true, template: '' })
class TestPage {}

describe('Separation of Super Admin and outlet routes', () => {
  let harness: RouterTestingHarness;
  let router: Router;
  let owner: boolean;
  let shop: number;
  let signedIn: boolean;
  let current: boolean;

  beforeEach(async () => {
    owner = current = signedIn = true;
    shop = 0;
    // Exercise the actual route table and its guards without loading business data.
    const testRoutes = routes.map(route => route.loadComponent
      ? { ...route, loadComponent: undefined, component: TestPage, canDeactivate: [] } : route);
    TestBed.configureTestingModule({ providers: [
      provideRouter(testRoutes),
      { provide: AuthApi, useValue: {
        isSuperAdmin: () => owner, isLoggedIn: () => signedIn,
        isAdmin: () => true, isManagerOrAdmin: () => true,
        isCurrentSession: () => current, getCurrentShopId: () => shop
      } }
    ] });
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  });

  async function check(url: string, expected: string) {
    await harness.navigateByUrl(url);
    expect(router.url).withContext(url).toBe(expected);
  }

  it('allows only platform pages even after selecting an outlet', async () => {
    for (const id of [0, 8]) {
      shop = id;
      for (const path of ['dashboard', 'billing', 'completed', 'pending', 'products', 'expenses',
        'coupons', 'day-close', 'reports', 'users', 'settings?tab=printer', 'stock', 'unknown']) {
        await check('/' + path, '/cafes');
      }
      await check('/account', '/account');
      await check('/cafes', '/cafes');
    }
  });

  it('requires an explicit matching outlet even on query changes and back navigation', async () => {
    for (const path of ['/outlet-users', '/outlet-details']) {
      shop = 0;
      await check(path + '?outlet=0', '/cafes');
      shop = 8;
      await check(path, '/cafes');
      await check(path + '?outlet=8', path + '?outlet=8');
      await check(path + '?outlet=9', '/cafes');
      await check(path + '?outlet=8&outlet=8', '/cafes');
      current = false;
      await check(path + '?outlet=8', '/cafes');
      current = true;
    }
  });

  it('keeps outlet admins on the POS and requires a login for all private routes', async () => {
    owner = false;
    shop = 8;
    for (const path of ['/cafes', '/account', '/outlet-users?outlet=8', '/outlet-details?outlet=8']) {
      await check(path, '/billing');
    }
    await check('/users', '/users');
    await check('/settings?tab=printer', '/settings?tab=printer');
    signedIn = false;
    for (const path of ['/billing', '/cafes', '/account', '/outlet-users?outlet=8', '/outlet-details?outlet=8']) {
      await check(path, '/login');
    }
  });
});
