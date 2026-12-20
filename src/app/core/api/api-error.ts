import { HttpErrorResponse } from '@angular/common/http';

/**
 * The message to show for a failed API call. The backend answers
 * { code, message }; some older endpoints use msg or error instead.
 */
export function apiErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Cannot reach the server. Check the internet connection and try again.';
    const body: any = err.error;
    const text = typeof body === 'string' ? body : (body?.message || body?.msg || body?.error);
    if (typeof text === 'string' && text.trim()) return text;
    if (err.status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
    return fallback;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

/** The backend's machine-readable error code, if any (e.g. PRICE_CHANGED). */
export function apiErrorCode(err: unknown): string | null {
  return err instanceof HttpErrorResponse && err.error && typeof err.error === 'object'
    ? (err.error.code ?? null)
    : null;
}
