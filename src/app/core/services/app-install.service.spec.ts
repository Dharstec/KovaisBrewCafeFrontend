import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { AppInstallService } from './app-install.service';
import { ToastService } from './toast.service';

describe('Browser app installation', () => {
  const updates = new Subject<{ type: string }>();
  let service: AppInstallService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      { provide: SwUpdate, useValue: { isEnabled: true, versionUpdates: updates } },
      { provide: ToastService, useValue: { info: jasmine.createSpy(), warn: jasmine.createSpy() } }
    ] });
    service = TestBed.inject(AppInstallService);
  });

  it('uses a browser install prompt only once and removes it when installed elsewhere', async () => {
    const prompt = jasmine.createSpy().and.resolveTo();
    const offer = () => window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt, userChoice: Promise.resolve({ outcome: 'dismissed' })
    }));
    expect(service.available()).toBeNull();
    expect(offer()).toBeFalse();
    expect(service.available()).toBeTruthy();
    await service.install();
    await service.install();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(service.available()).toBeNull();
    offer();
    window.dispatchEvent(new Event('appinstalled'));
    expect(service.available()).toBeNull();
  });

  it('offers updates on demand without interrupting checkout', () => {
    updates.next({ type: 'VERSION_DETECTED' });
    expect(service.updateReady()).toBeFalse();
    updates.next({ type: 'VERSION_READY' });
    expect(service.updateReady()).toBeTrue();
    expect(TestBed.inject(ToastService).info).toHaveBeenCalledTimes(1);
  });
});
