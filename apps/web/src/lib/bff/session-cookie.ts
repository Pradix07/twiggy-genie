/**
 * Server-only BFF authentication cookie configuration (foundation for Milestone 3).
 *
 * Security invariants:
 * - Only the opaque session `accessToken` will be stored in an HttpOnly cookie.
 * - `previewToken` and `approvalToken` MUST NEVER be stored in cookies,
 *   localStorage, sessionStorage, or URLs.
 */

export const SESSION_COOKIE_NAME = 'tg_session' as const;

export function getSessionCookieOptions(expiresAt?: Date) {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax' as const,
    path: '/',
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}
