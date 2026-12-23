/**
 * Public web configuration constants (never include secrets here).
 */
export const WEB_CONFIG = {
  appName: 'Twiggy Genie',
  tagline: 'Discover Great Food Around You',
  apiBaseUrl: (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, ''),
} as const;
