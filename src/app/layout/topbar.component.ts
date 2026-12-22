import { Component, ElementRef, HostListener, OnInit, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthApi } from '../core/api/auth.api';
import { ThemeService } from '../core/services/theme.service';

type Panel = 'more' | 'profile' | 'shop';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './topbar.component.html',
  styleUrls: ['./topbar.component.scss']
})
export class TopbarComponent implements OnInit {
  private readonly auth = inject(AuthApi);
  private readonly router = inject(Router);
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  readonly theme = inject(ThemeService);
  readonly appearances = ['light', 'dark', 'system'] as const;
  readonly userName = this.auth.getUser()?.user_name || 'User';
  readonly isAdmin = this.auth.isAdmin();
  readonly userRole = this.isAdmin ? 'Administrator' : this.auth.isManagerOrAdmin() ? 'Manager' : 'Staff';
  private readonly menu = this.auth.getMenu();

  readonly main = [
    { url: '/dashboard', label: 'Dashboard', visible: this.menu.Billing },
    { url: '/billing', label: 'Billing', visible: this.menu.Billing },
    { url: '/pending', label: 'Pending', visible: this.menu.Billing },
    { url: '/completed', label: 'Completed', visible: this.menu.Billing },
    { url: '/products', label: 'Menu', visible: this.menu.Material }
  ].filter(link => link.visible);

  readonly more = [
    { url: '/expenses', label: 'Daily spend', visible: true, icon: 'M3 5h17v14H3zM20 9h-6v6h6M16.5 12h.01' },
    { url: '/day-close', label: 'Day close', visible: true, icon: 'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M9 15l2 2 4-4' },
    { url: '/reports', label: 'Reports', visible: this.auth.isManagerOrAdmin(), icon: 'M4 4v16h17M9 15v-4m5 4V4m5 11V8' },
    { url: '/coupons', label: 'Coupons', visible: this.isAdmin, icon: 'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 5v2m0 4v2m0 4v2' },
    { url: '/users', label: 'Users & roles', visible: this.isAdmin, icon: 'M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M5 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0M16 3a4 4 0 0 1 0 8m2 3q4 1 4 6' },
    { url: '/settings', label: 'Settings', visible: true, icon: 'M3 7h9m5 0h4M3 17h4m5 0h9M12 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M7 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0' }
  ].filter(link => link.visible);
  readonly allLinks = [...this.main, ...this.more];
  readonly currentShopId = this.auth.getCurrentShopId();
  shops: { id: number; name: string }[] = [];
  panel: Panel | null = null;

  get currentShopName(): string {
    return this.shops.find(s => s.id === this.currentShopId)?.name || `Shop ${this.currentShopId}`;
  }

  get currentSection(): string | undefined {
    return this.more.find(link => this.router.isActive(link.url, false))?.label;
  }

  ngOnInit(): void {
    if (this.isAdmin) {
      this.auth.getShops().subscribe({
        next: res => { this.shops = res?.data || []; },
        error: () => {}
      });
    }
  }

  @HostListener('document:click', ['$event'])
  @HostListener('document:focusin', ['$event'])
  onOutside(event: Event): void {
    if (!this.panel) return;
    const owner = this.element.nativeElement.querySelector(`[data-panel="${this.panel}"]`);
    if (!owner?.contains(event.target as Node)) this.panel = null;
  }

  @HostListener('document:keydown.escape')
  closeMenu(): void {
    if (!this.panel) return;
    this.element.nativeElement.querySelector<HTMLButtonElement>(`[data-panel="${this.panel}"] > button`)?.focus();
    this.panel = null;
  }

  toggle(panel: Panel): void {
    this.panel = this.panel === panel ? null : panel;
  }

  switchShop(shopId: number): void {
    this.panel = null;
    if (shopId === this.currentShopId) return;
    this.auth.setCurrentShopId(shopId);
    window.location.reload();
  }

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
