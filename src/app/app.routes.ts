import { Routes } from '@angular/router';
import { authGuard, adminGuard, managerGuard, platformGuard, outletGuard } from './core/auth.guard';
import type { BillingPage } from './features/billing/billing.page';

export const routes: Routes = [
  { path: '', redirectTo: 'login', pathMatch: 'full' },

  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login.page')
        .then(m => m.LoginPage)
  },

  /* 🔑 PASSWORD RESET — no sign-in needed */
  {
    path: 'forgot-password',
    loadComponent: () =>
      import('./features/auth/forgot-password.page')
        .then(m => m.ForgotPasswordPage)
  },
  {
    path: 'reset-password',
    loadComponent: () =>
      import('./features/auth/reset-password.page')
        .then(m => m.ResetPasswordPage)
  },

  {
    path: 'cafes',
    data: { platform: true },
    canActivate: [authGuard, platformGuard],
    loadComponent: () => import('./features/cafes/cafes.page').then(m => m.CafesPage)
  },

  {
    path: 'account',
    data: { platform: true, platformTab: 'account' },
    canActivate: [authGuard, platformGuard],
    loadComponent: () => import('./features/settings/platform-settings.page').then(m => m.PlatformSettingsPage)
  },
  {
    path: 'outlet-users',
    data: { platform: true },
    canActivate: [authGuard, platformGuard, outletGuard],
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    loadComponent: () => import('./features/users/users.page').then(m => m.UsersPage)
  },
  {
    path: 'outlet-details',
    data: { platform: true, platformTab: 'receipt' },
    canActivate: [authGuard, platformGuard, outletGuard],
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    loadComponent: () => import('./features/settings/platform-settings.page').then(m => m.PlatformSettingsPage)
  },

  {
    path: 'dashboard',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/dashboard/dashboard.page')
        .then(m => m.DashboardPage)
  },

  {
    path: 'billing',
    canActivate: [authGuard],
    canDeactivate: [(page: BillingPage) => page.canLeave()],
    loadComponent: () =>
      import('./features/billing/billing.page')
        .then(m => m.BillingPage)
  },

  {
    path: 'pending',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/pending/pending.page')
        .then(m => m.PendingPage)
  },

  {
    path: 'completed',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/completed/completed.page')
        .then(m => m.CompletedPage)
  },

  {
    path: 'products',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/products/products.page')
        .then(m => m.ProductsPage)
  },

  {
    path: 'coupons',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/coupon/coupon-list.page')
        .then(m => m.CouponListPage)
  },

  {
    path: 'expenses',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/spendPage/spend.page')
        .then(m => m.SpendPage)
  },

  /* 🧾 DAY CLOSE (Z report) — everyone at the till */
  {
    path: 'day-close',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/day-close/day-close.page')
        .then(m => m.DayClosePage)
  },

  /* ⚙️ SETTINGS — printer (this device), receipt (admin), password */
  {
    path: 'settings',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/settings/settings.page')
        .then(m => m.SettingsPage)
  },

  /* 📊 REPORTS — Admin / Manager */
  {
    path: 'reports',
    canActivate: [authGuard, managerGuard],
    loadComponent: () =>
      import('./features/reports/reports.page')
        .then(m => m.ReportsPage)
  },

  /* 👤 USER MANAGEMENT — Admin only */
  {
    path: 'users',
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import('./features/users/users.page')
        .then(m => m.UsersPage)
  },

  /* Removed modules (stock, HR): old bookmarks land on the dashboard */
  { path: 'stock',       redirectTo: 'dashboard' },
  { path: 'stock-count', redirectTo: 'dashboard' },
  { path: 'targets',     redirectTo: 'dashboard' },
  { path: 'attendance',  redirectTo: 'dashboard' },
  { path: 'advance',     redirectTo: 'dashboard' },
  { path: 'employees',   redirectTo: 'dashboard' },
  { path: 'salary',      redirectTo: 'dashboard' },

  { path: '**', redirectTo: 'dashboard' }
];
