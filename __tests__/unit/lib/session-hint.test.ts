/**
 * @jest-environment node
 */
import { hasSessionCookie } from '@/lib/session-hint';

// Refs #327: public pages asked for /api/user on every anonymous visit and
// logged a 401. The Kinde session lives in httpOnly cookies, so the server
// tells the client whether there is anything to ask for.
describe('hasSessionCookie', () => {
  it('is false for a visitor without cookies', () => {
    expect(hasSessionCookie([])).toBe(false);
  });

  it('is false when only unrelated cookies are present', () => {
    expect(hasSessionCookie(['theme', '_ga', 'pendingCheckout', 'user_prefs'])).toBe(false);
  });

  it.each(['access_token', 'id_token', 'refresh_token'])('is true when %s is present', (name) => {
    expect(hasSessionCookie(['theme', name])).toBe(true);
  });

  it('is true for a token that Kinde split across numbered cookies', () => {
    expect(hasSessionCookie(['access_token1'])).toBe(true);
  });

  it('is true when only the refresh token is left (access token expired)', () => {
    expect(hasSessionCookie(['refresh_token'])).toBe(true);
  });
});
