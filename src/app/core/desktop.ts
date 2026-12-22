/** Only the packaged app's isolated preload exposes this small interface. */
export interface CafeDesktop {
  readonly platform: string;
  readonly version: string;
  printers(): Promise<{ name: string; driver?: string; port?: string; status?: string }[]>;
  print(job: { name: string; data: string; copies: number }): Promise<{ bytes: number; copies: number }>;
}

declare global {
  interface Window { readonly cafeDesktop?: CafeDesktop }
}

export const desktop = typeof window === 'undefined' ? undefined : window.cafeDesktop;
