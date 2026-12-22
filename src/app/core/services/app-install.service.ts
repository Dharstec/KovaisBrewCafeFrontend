import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { desktop } from '../desktop';
import { ToastService } from './toast.service';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Install in the current browser profile. Orders always require the live billing API. */
@Injectable({ providedIn: 'root' })
export class AppInstallService {
  private readonly toasts = inject(ToastService);
  private readonly request = signal<InstallEvent | null>(null);
  readonly available = this.request.asReadonly();
  readonly updateReady = signal(false);

  constructor() {
    if (desktop || typeof window === 'undefined') return;
    const updates = inject(SwUpdate, { optional: true });
    if (updates?.isEnabled) {
      updates.versionUpdates.pipe(takeUntilDestroyed()).subscribe(event => {
        if (event.type !== 'VERSION_READY') return;
        this.updateReady.set(true);
        this.toasts.info('Update ready', 'Finish the current order, then reopen the app or update from your account menu.');
      });
    }
    if (window.matchMedia('(display-mode: standalone)').matches) return;

    const offer = (event: Event) => {
      event.preventDefault();
      this.request.set(event as InstallEvent);
    };
    const clear = () => this.request.set(null);
    window.addEventListener('beforeinstallprompt', offer);
    window.addEventListener('appinstalled', clear);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('beforeinstallprompt', offer);
      window.removeEventListener('appinstalled', clear);
    });
  }

  async install(): Promise<void> {
    const event = this.request();
    if (!event) return;
    this.request.set(null);
    try {
      await event.prompt();
      await event.userChoice;
    } catch {
      this.toasts.warn('Could not install', 'Open the browser menu to install this app.');
    }
  }

  reload(): void {
    // Uses the normal close guard so a cashier can still cancel with an open order.
    if (this.updateReady()) window.location.reload();
  }
}
