import { Component, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { CommonModule } from '@angular/common';
import { TopbarComponent } from './layout/topbar.component';
import { ToastComponent } from './shared/toast/toast.component';
import { PrintHostComponent } from './shared/print-host/print-host.component';
import { ReceiptChoiceComponent } from './shared/receipt-choice.component';
import { ReceiptPrintService } from './core/services/receipt-print.service';
import { AppInstallService } from './core/services/app-install.service';
import { ThemeService } from './core/services/theme.service';
import { AuthApi } from './core/api/auth.api';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, TopbarComponent, ToastComponent, PrintHostComponent, ReceiptChoiceComponent],
  templateUrl: './app.component.html',
})
export class AppComponent {

  readonly install = inject(AppInstallService);
  readonly theme = inject(ThemeService);
  router = inject(Router);
  auth = inject(AuthApi);
  readonly printer = inject(ReceiptPrintService);

  get showHeader(): boolean {
    return this.auth.isLoggedIn() && !this.router.url.includes('/login');
  }
}
