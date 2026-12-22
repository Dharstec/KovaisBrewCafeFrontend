import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, Router } from '@angular/router';
import { AuthApi } from './api/auth.api';


/* ---------- AUTH GUARD ---------- */
export function authGuard(route: ActivatedRouteSnapshot) {
  const auth = inject(AuthApi);
  const router = inject(Router);

  if (!auth.isLoggedIn()) return router.parseUrl('/login');
  // A selected outlet scopes administration only. It never grants access to the till.
  if (auth.isSuperAdmin() && route.data['platform'] !== true) return router.parseUrl('/cafes');
  return true;
}

export function outletGuard(route: ActivatedRouteSnapshot) {
  const auth = inject(AuthApi);
  const ids = route.queryParamMap.getAll('outlet');
  const id = auth.getCurrentShopId();
  return (auth.isCurrentSession() && Number.isSafeInteger(id) && id > 0 &&
    ids.length === 1 && ids[0] === String(id)) || inject(Router).parseUrl('/cafes');
}

export function platformGuard() {
  const auth = inject(AuthApi);
  return auth.isSuperAdmin() || inject(Router).parseUrl('/billing');
}

/* ---------- ADMIN GUARD ---------- */
export function adminGuard() {
  const auth = inject(AuthApi);
  const router = inject(Router);

  if (auth.isAdmin()) {
    return true;
  }

  return router.parseUrl('/dashboard');
}

/* ---------- ADMIN OR MANAGER GUARD ---------- */
export function managerGuard() {
  const auth = inject(AuthApi);
  const router = inject(Router);

  if (auth.isManagerOrAdmin()) {
    return true;
  }

  return router.parseUrl('/dashboard');
}
