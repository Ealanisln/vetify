import { cookies } from 'next/headers';

/**
 * Whether the request carries a Kinde session cookie.
 *
 * The session cookies are httpOnly, so client components cannot tell an
 * anonymous visitor from a signed-in one without asking the server, and the
 * endpoints they ask (/api/user, /api/auth/me) answer 401 to anonymous
 * visitors, which the browser logs as a console error on every public page.
 *
 * This is only a hint to skip those requests. It is not an auth check: a
 * cookie may be present and expired, so `true` means "ask the API as usual"
 * and only `false` means "there is certainly no session".
 */

// Kinde splits long tokens across numbered cookies (access_token, access_token1...)
const SESSION_COOKIE_PREFIXES = ['access_token', 'id_token', 'refresh_token'];

export function hasSessionCookie(cookieNames: string[]): boolean {
  return cookieNames.some((name) =>
    SESSION_COOKIE_PREFIXES.some((prefix) => name.startsWith(prefix))
  );
}

/** Server-side: reads the hint from the current request. */
export async function getSessionHint(): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    return hasSessionCookie(cookieStore.getAll().map((cookie) => cookie.name));
  } catch {
    // Outside a request scope there is nothing to read; keep the old
    // behaviour and let the client ask.
    return true;
  }
}
