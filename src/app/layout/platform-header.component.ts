import { Component, ElementRef, HostListener, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthApi } from '../core/api/auth.api';
import { AppInstallService } from '../core/services/app-install.service';
import { ThemeService } from '../core/services/theme.service';

@Component({
  selector: 'app-platform-header',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './platform-header.component.html',
  styleUrl: './platform-header.component.scss'
})
export class PlatformHeaderComponent {
  private readonly auth = inject(AuthApi);
  private readonly router = inject(Router);
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  readonly theme = inject(ThemeService);
  readonly install = inject(AppInstallService);
  readonly appearances = ['light', 'dark', 'system'] as const;
  readonly userName = this.auth.getUser()?.user_name || 'Super Admin';
  open = false;

  @HostListener('document:click', ['$event'])
  @HostListener('document:focusin', ['$event'])
  onOutside(event: Event): void {
    if (!this.element.nativeElement.querySelector('.profile')?.contains(event.target as Node)) this.open = false;
  }

  @HostListener('document:keydown.escape')
  closeMenu(): void {
    if (!this.open) return;
    this.open = false;
    this.element.nativeElement.querySelector<HTMLButtonElement>('.profile-trigger')?.focus();
  }

  logout(): void {
    this.auth.logout();
    this.router.navigateByUrl('/login');
  }
}
