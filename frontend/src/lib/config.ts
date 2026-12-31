/** Environment-based config. NEXT_PUBLIC_* values are inlined at build time. */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8080').replace(/\/+$/, '');
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? `${API_URL.replace(/^http/, 'ws')}/ws`;
