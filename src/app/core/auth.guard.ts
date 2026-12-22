import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthApi } from './api/auth.api';


/* ---------- AUTH GUARD ---------- */
export function authGuard() {
  const auth = inject(AuthApi);
  const router = inject(Router);

  if (auth.isLoggedIn()) {
    return true;
  }

  return router.parseUrl('/login');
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
