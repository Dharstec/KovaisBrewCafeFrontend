import { Component, inject, OnInit, HostListener } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { CommonModule } from '@angular/common';
import { AuthApi } from '../core/api/auth.api';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive],
  templateUrl: './topbar.component.html',
  styleUrls: ['./topbar.component.scss']
})
export class TopbarComponent implements OnInit {

  auth     = inject(AuthApi);
  router   = inject(Router);

  menuOpen      = false;
  moreOpen      = false;   // desktop "More" dropdown
  moreMobileOpen = false;  // mobile drawer "More" section
  profileOpen   = false;   // desktop profile dropdown

  menu      = this.auth.getMenu();
  isAdmin   = this.auth.isAdmin();
  isManager = this.auth.isManagerOrAdmin();

  shops: { id: number; name: string }[] = [];
  currentShopId = this.auth.getCurrentShopId();
  shopMenuOpen = false;

  get userName():    string { return this.auth.getUser()?.user_name || 'User'; }
  get userInitial(): string { return this.userName.charAt(0).toUpperCase(); }
  get userRole(): string {
    const r = this.auth.getRole();
    if (r === 'Admin')   return 'Administrator';
    if (r === 'Manager') return 'Manager';
    return 'Staff';
  }

  /* Close dropdowns when clicking outside */
  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (!target.closest('.hr-dropdown-wrap'))  this.moreOpen     = false;
    if (!target.closest('.profile-wrap'))       this.profileOpen  = false;
    if (!target.closest('.shop-switcher-wrap')) this.shopMenuOpen = false;
  }

  toggleShopMenu() { this.shopMenuOpen = !this.shopMenuOpen; }

  switchShop(shopId: number) {
    if (shopId === this.currentShopId) { this.shopMenuOpen = false; return; }
    this.auth.setCurrentShopId(shopId);
    this.currentShopId = shopId;
    this.shopMenuOpen = false;
    // Hard reload so all loaded data refetches under the new shop
    window.location.reload();
  }

  get currentShopName(): string {
    return this.shops.find(s => s.id === this.currentShopId)?.name || `Shop ${this.currentShopId}`;
  }

  toggleMenu()       { this.menuOpen       = !this.menuOpen; }
  toggleMore()       { this.moreOpen       = !this.moreOpen; }
  toggleMoreMobile() { this.moreMobileOpen = !this.moreMobileOpen; }
  toggleProfile()    { this.profileOpen    = !this.profileOpen; }

  ngOnInit() {
    if (this.isAdmin) {
      this.auth.getShops().subscribe({
        next: res => { this.shops = res?.data || []; },
        error: () => {}
      });
    }
  }

  openSettings(tab: 'printer' | 'account') {
    this.profileOpen = false;
    this.closeAll();
    this.router.navigate(['/settings'], { queryParams: { tab } });
  }

  logout() {
    this.auth.logout();
    this.router.navigate(['/login']);
  }

  closeAll() {
    this.menuOpen       = false;
    this.moreOpen       = false;
    this.moreMobileOpen = false;
  }
}
