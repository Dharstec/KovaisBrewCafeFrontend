import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';

describe('Device appearance', () => {
  const key = 'kb_appearance';
  let saved: string | null;
  let originalTheme: string | null;
  let media: MediaQueryList;

  beforeEach(() => {
    saved = localStorage.getItem(key);
    originalTheme = document.documentElement.getAttribute('data-theme');
    localStorage.removeItem(key);
    media = Object.assign(new EventTarget(), { matches: false }) as MediaQueryList;
    spyOn(window, 'matchMedia').and.returnValue(media);
  });

  afterEach(() => {
    if (saved === null) localStorage.removeItem(key);
    else localStorage.setItem(key, saved);
    if (originalTheme === null) document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', originalTheme);
  });

  function setSystem(dark: boolean) {
    Object.assign(media, { matches: dark });
    media.dispatchEvent(new Event('change'));
  }

  it('follows the system until an explicit choice, and can return to system mode', () => {
    const theme = TestBed.inject(ThemeService);
    expect(theme.choice()).toBe('system');
    setSystem(true);
    expect(theme.dark()).toBeTrue();
    theme.toggle();
    expect(localStorage.getItem(key)).toBe('light');
    setSystem(false);
    setSystem(true);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    theme.select('system');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('restores the saved choice and follows changes from another tab', () => {
    localStorage.setItem(key, 'dark');
    const theme = TestBed.inject(ThemeService);
    expect(theme.dark()).toBeTrue();
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'light' }));
    expect(theme.dark()).toBeFalse();
  });

  it('can change the theme when local storage is blocked', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('blocked');
    spyOn(Storage.prototype, 'setItem').and.throwError('blocked');
    const theme = TestBed.inject(ThemeService);
    theme.toggle();
    expect(theme.dark()).toBeTrue();
  });
});
