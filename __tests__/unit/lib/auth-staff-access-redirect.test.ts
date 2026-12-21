/**
 * @jest-environment node
 *
 * The denial thrown by lib/auth must remain a redirect for Next.js itself:
 * this runs against the real next/navigation and Next's own redirect check,
 * so a Next upgrade that changes the redirect error breaks here first.
 */

jest.mock('next/navigation', () => jest.requireActual('next/navigation'));

jest.mock('@kinde-oss/kinde-auth-nextjs/server', () => ({
  getKindeServerSession: () => ({
    getUser: async () => ({ id: 'kp_user-1', email: 'ana@example.com' }),
  }),
}));

jest.mock('@/lib/db/queries/users', () => ({
  findOrCreateUser: async () => ({
    id: 'kp_user-1',
    email: 'ana@example.com',
    tenant: { id: 'tenant-1' },
    clinicAccess: { staff: null, isOwner: false, denied: 'REMOVED' },
  }),
  findUserById: jest.fn(),
  getTenantOwnerId: jest.fn(),
}));

jest.mock('@/lib/prisma', () => ({ prisma: {} }));

import { isRedirectError } from 'next/dist/client/components/redirect-error';
import { getRedirectError } from 'next/dist/client/components/redirect';
import { requireAuth } from '@/lib/auth';
import {
  isStaffAccessDeniedError,
  staffAccessDeniedResponseFor,
  STAFF_ACCESS_DENIED_PATH,
} from '@/lib/staff-access';

describe('staff access denial with the real Next.js redirect', () => {
  it('is a redirect to the explanation page for Next.js and a 403 for route handlers', async () => {
    const error = await requireAuth().then(
      () => null,
      (thrown: unknown) => thrown
    );

    expect(isRedirectError(error)).toBe(true);
    expect((error as { digest: string }).digest).toContain(`;${STAFF_ACCESS_DENIED_PATH};`);

    expect(isStaffAccessDeniedError(error)).toBe(true);
    expect((error as Error).message).toContain('Access denied');
    expect(staffAccessDeniedResponseFor(error)?.status).toBe(403);
  });

  it('does not treat an ordinary redirect or error as a denial', () => {
    const plainRedirect = getRedirectError('/onboarding', 'replace' as never);

    expect(isStaffAccessDeniedError(plainRedirect)).toBe(false);
    expect(staffAccessDeniedResponseFor(new Error('Access denied. Nope'))).toBeNull();
  });
});
