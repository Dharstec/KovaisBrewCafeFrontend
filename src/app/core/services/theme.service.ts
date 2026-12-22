import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';

export type Appearance = 'system' | 'light' | 'dark';
const STORAGE_KEY = 'kb_appearance';

function preference(value: string | null): Appearance {
  return value === 'light' || value === 'dark' ? value : 'system';
}

/** A till remembers its appearance across logins. Receipts have their own print styles. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly doc = inject(DOCUMENT);
  private readonly mode = signal<Appearance>('system');
  private readonly systemDark = signal(false);
  readonly choice = this.mode.asReadonly();
  readonly dark = computed(() => this.choice() === 'system' ? this.systemDark() : this.choice() === 'dark');

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const updateSystem = () => {
      this.systemDark.set(media.matches);
      this.apply();
    };
    const sync = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      this.mode.set(preference(event.newValue));
      this.apply();
    };
    try { this.mode.set(preference(localStorage.getItem(STORAGE_KEY))); } catch { /* Private browsing */ }
    updateSystem();
    media.addEventListener('change', updateSystem);
    window.addEventListener('storage', sync);
    inject(DestroyRef).onDestroy(() => {
      media.removeEventListener('change', updateSystem);
      window.removeEventListener('storage', sync);
    });
  }

  toggle(): void {
    this.select(this.dark() ? 'light' : 'dark');
  }

  select(value: Appearance): void {
    this.mode.set(value);
    this.apply();
    try { localStorage.setItem(STORAGE_KEY, value); } catch { /* Still usable in this tab. */ }
  }

  private apply(): void {
    this.doc.documentElement.dataset['theme'] = this.dark() ? 'dark' : 'light';
    this.doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', this.dark() ? '#101d19' : '#103f34');
  }
}
