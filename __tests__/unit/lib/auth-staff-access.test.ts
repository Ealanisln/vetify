/**
 * @jest-environment node
 *
 * A deactivated or removed staff member loses access: every auth helper in
 * lib/auth denies through the access resolved by findOrCreateUser, and
 * "no staff row" grants owner access only to the real owner.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

const mockGetUser = jest.fn();
jest.mock('@kinde-oss/kinde-auth-nextjs/server', () => ({
  getKindeServerSession: () => ({ getUser: () => mockGetUser() }),
}));

const mockFindOrCreateUser = jest.fn();
const mockGetTenantOwnerId = jest.fn();
jest.mock('@/lib/db/queries/users', () => ({
  findOrCreateUser: (...args: unknown[]) => mockFindOrCreateUser(...args),
  findUserById: jest.fn(),
  getTenantOwnerId: (...args: unknown[]) => mockGetTenantOwnerId(...args),
}));

jest.mock('@/lib/serializers', () => ({
  serializeTenant: (tenant: unknown) => tenant,
  serializeUser: (user: unknown) => user,
}));

const mockStaffFindUnique = jest.fn();
jest.mock('@/lib/prisma', () => ({
  prisma: { staff: { findUnique: (...args: unknown[]) => mockStaffFindUnique(...args) } },
}));

// Same shape as the error next/navigation's redirect() throws
const mockRedirect = jest.fn((url: string) => {
  const error = new Error('NEXT_REDIRECT') as Error & { digest: string };
  error.digest = `NEXT_REDIRECT;replace;${url};307;`;
  throw error;
});
jest.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
}));

import {
  getAuthenticatedUser,
  getAuthenticatedUserWithOptionalTenant,
  requireAuth,
  requireAuthWithStaff,
  requirePermission,
} from '@/lib/auth';
import {
  isStaffAccessDeniedError,
  STAFF_ACCESS_DENIED_PATH,
} from '@/lib/staff-access';

const staff = (overrides: Record<string, unknown> = {}) => ({
  id: 'staff-1',
  name: 'Ana López',
  position: 'ASSISTANT',
  email: 'ana@example.com',
  isActive: true,
  tenantId: 'tenant-1',
  ...overrides,
});

const buildUser = (clinicAccess: unknown) => ({
  id: 'kp_user-1',
  email: 'ana@example.com',
  tenant: { id: 'tenant-1', name: 'Clínica' },
  ...(clinicAccess === undefined ? {} : { clinicAccess }),
});

const active = (overrides: Record<string, unknown> = {}) =>
  buildUser({ staff: staff(overrides), isOwner: null, denied: null });
const inactive = () =>
  buildUser({ staff: staff({ isActive: false }), isOwner: false, denied: 'INACTIVE' });
const removed = () => buildUser({ staff: null, isOwner: false, denied: 'REMOVED' });
const ownerWithoutStaff = () => buildUser({ staff: null, isOwner: true, denied: null });

async function caught(fn: () => Promise<unknown>): Promise<any> {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error('Expected the call to throw');
}

describe('staff access in lib/auth', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUser.mockResolvedValue({ id: 'kp_user-1', email: 'ana@example.com' });
  });

  describe('getAuthenticatedUser', () => {
    it('returns active staff', async () => {
      mockFindOrCreateUser.mockResolvedValue(active());

      await expect(getAuthenticatedUser()).resolves.toMatchObject({ id: 'kp_user-1' });
    });

    it.each([
      ['inactive staff', inactive],
      ['a removed user still linked to the clinic', removed],
    ])('denies %s', async (_label, build) => {
      mockFindOrCreateUser.mockResolvedValue(build());

      const error = await caught(() => getAuthenticatedUser());

      expect(isStaffAccessDeniedError(error)).toBe(true);
    });

    it('throws an error that route handlers map to 403 and pages follow as a redirect', async () => {
      mockFindOrCreateUser.mockResolvedValue(inactive());

      const error = await caught(() => getAuthenticatedUser());

      // Route handlers: the existing "Access denied" convention
      expect(error.message).toContain('Access denied');
      // Pages: still a Next.js redirect to the explanation page
      expect(mockRedirect).toHaveBeenCalledWith(STAFF_ACCESS_DENIED_PATH);
      expect(error.digest).toBe(`NEXT_REDIRECT;replace;${STAFF_ACCESS_DENIED_PATH};307;`);
      expect(error.message).toContain('NEXT_REDIRECT');
      expect(error.reason).toBe('INACTIVE');
    });

    it('lets the explanation page read a denied user', async () => {
      mockFindOrCreateUser.mockResolvedValue(inactive());

      const user = await getAuthenticatedUser({ allowDeniedStaff: true });

      expect(user.clinicAccess?.denied).toBe('INACTIVE');
      expect(mockRedirect).not.toHaveBeenCalled();
    });

    it('does not pass allowDeniedStaff down to the user query', async () => {
      mockFindOrCreateUser.mockResolvedValue(active());

      await getAuthenticatedUser({ allowDeniedStaff: true, autoAcceptInvitations: false });

      expect(mockFindOrCreateUser.mock.calls[0][1]).toEqual({ autoAcceptInvitations: false });
    });
  });

  describe('requireAuth', () => {
    it('denies inactive staff', async () => {
      mockFindOrCreateUser.mockResolvedValue(inactive());

      const error = await caught(() => requireAuth());

      expect(isStaffAccessDeniedError(error)).toBe(true);
    });

    it('returns user and tenant for active staff, without the access details', async () => {
      mockFindOrCreateUser.mockResolvedValue(active());

      const { user, tenant } = await requireAuth();

      expect(tenant.id).toBe('tenant-1');
      expect(user).not.toHaveProperty('clinicAccess');
    });

    it('lets the owner without a staff row in', async () => {
      mockFindOrCreateUser.mockResolvedValue(ownerWithoutStaff());

      await expect(requireAuth()).resolves.toMatchObject({ tenant: { id: 'tenant-1' } });
    });
  });

  describe('getAuthenticatedUserWithOptionalTenant', () => {
    it('denies inactive staff instead of sending them back to the dashboard', async () => {
      mockFindOrCreateUser.mockResolvedValue(inactive());

      const error = await caught(() => getAuthenticatedUserWithOptionalTenant());

      expect(isStaffAccessDeniedError(error)).toBe(true);
    });
  });

  describe('requireAuthWithStaff', () => {
    it('takes the staff row from the user query, with no second query', async () => {
      mockFindOrCreateUser.mockResolvedValue(active());

      const result = await requireAuthWithStaff();

      expect(result.staff).toMatchObject({ id: 'staff-1', position: 'ASSISTANT' });
      expect(mockStaffFindUnique).not.toHaveBeenCalled();
    });
  });

  describe('requirePermission', () => {
    it('grants MANAGER level to the owner without a staff row', async () => {
      mockFindOrCreateUser.mockResolvedValue(ownerWithoutStaff());

      const result = await requirePermission('staff', 'write');

      expect(result.position).toBe('MANAGER');
      expect(result.staff).toBeNull();
    });

    it('does not treat a missing staff row as owner when the user is not the owner', async () => {
      // Access details missing: the helper must verify ownership itself
      mockFindOrCreateUser.mockResolvedValue(buildUser(undefined));
      mockStaffFindUnique.mockResolvedValue(null);
      mockGetTenantOwnerId.mockResolvedValue('kp_owner');

      const error = await caught(() => requirePermission('staff', 'write'));

      expect(error.message).toContain('Access denied');
      expect(mockGetTenantOwnerId).toHaveBeenCalledWith('tenant-1');
    });

    it('still grants MANAGER level to a verified owner when access details are missing', async () => {
      mockFindOrCreateUser.mockResolvedValue(buildUser(undefined));
      mockStaffFindUnique.mockResolvedValue(null);
      mockGetTenantOwnerId.mockResolvedValue('kp_user-1');

      const result = await requirePermission('staff', 'write');

      expect(result.position).toBe('MANAGER');
    });

    it('denies a removed user before looking at permissions', async () => {
      mockFindOrCreateUser.mockResolvedValue(removed());

      const error = await caught(() => requirePermission('staff', 'read'));

      expect(isStaffAccessDeniedError(error)).toBe(true);
    });

    it('applies the position permissions for active staff', async () => {
      mockFindOrCreateUser.mockResolvedValue(active({ position: 'MANAGER' }));

      const result = await requirePermission('staff', 'write');

      expect(result.position).toBe('MANAGER');
      expect(mockGetTenantOwnerId).not.toHaveBeenCalled();
    });

    it('rejects active staff whose position lacks the permission and who is not the owner', async () => {
      mockFindOrCreateUser.mockResolvedValue(active({ position: 'ASSISTANT' }));
      mockGetTenantOwnerId.mockResolvedValue('kp_owner');

      const error = await caught(() => requirePermission('staff', 'delete'));

      expect(error.message).toContain("Access denied. You don't have permission");
      expect(isStaffAccessDeniedError(error)).toBe(false);
    });

    it('gives the owner MANAGER level even when their position lacks the permission', async () => {
      mockFindOrCreateUser.mockResolvedValue(active({ position: 'ASSISTANT' }));
      mockGetTenantOwnerId.mockResolvedValue('kp_user-1');

      const result = await requirePermission('staff', 'delete');

      expect(result.position).toBe('MANAGER');
    });
  });
});
