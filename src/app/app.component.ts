import { Component, HostListener, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router, RouterOutlet } from '@angular/router';
import { CommonModule, DOCUMENT } from '@angular/common';
import { PlatformHeaderComponent } from './layout/platform-header.component';
import { TopbarComponent } from './layout/topbar.component';
import { ToastComponent } from './shared/toast/toast.component';
import { PrintHostComponent } from './shared/print-host/print-host.component';
import { ReceiptChoiceComponent } from './shared/receipt-choice.component';
import { ReceiptPrintService } from './core/services/receipt-print.service';
import { AppInstallService } from './core/services/app-install.service';
import { ThemeService } from './core/services/theme.service';
import { AuthApi } from './core/api/auth.api';
import { BillingStore } from './core/state/billing.store';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, PlatformHeaderComponent, TopbarComponent, ToastComponent, PrintHostComponent, ReceiptChoiceComponent],
  templateUrl: './app.component.html',
})
export class AppComponent {

  readonly install = inject(AppInstallService);
  readonly theme = inject(ThemeService);
  router = inject(Router);
  auth = inject(AuthApi);
  readonly printer = inject(ReceiptPrintService);
  private readonly cart = inject(BillingStore);
  private readonly doc = inject(DOCUMENT);

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationStart && !this.auth.isLoggedIn()) {
        this.printer.finishPrinterChoice('cancel');
      }
    });
  }

  // Other tabs share local storage, but their menus, carts and open forms are in memory.
  // Also check pages restored from the browser's back/forward cache.
  @HostListener('window:storage', ['$event'])
  @HostListener('window:pageshow')
  checkSession(event?: StorageEvent): void {
    if (event && event.key !== null && !['token', 'user', 'shop_id'].includes(event.key)) return;
    if (this.auth.isCurrentSession()) return;
    this.cart.clear();
    this.printer.finishPrinterChoice('cancel');
    this.doc.defaultView?.location.reload();
  }

  get showHeader(): boolean {
    return this.auth.isLoggedIn() && !this.router.url.includes('/login');
  }
}
