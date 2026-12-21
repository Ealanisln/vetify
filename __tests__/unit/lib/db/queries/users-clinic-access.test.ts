/**
 * @jest-environment node
 *
 * findOrCreateUser / findUserById resolve the user's access to their clinic
 * from the same query that loads the tenant: an inactive or missing Staff row
 * denies access unless the user is the clinic owner.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../../../mocks/prisma';

jest.mock('@/lib/invitations/invitation-token', () => ({
  getPendingInvitationByEmail: jest.fn(),
  acceptInvitation: jest.fn(),
}));

import { findOrCreateUser, findUserById } from '@/lib/db/queries/users';
import {
  getPendingInvitationByEmail,
  acceptInvitation,
} from '@/lib/invitations/invitation-token';

const mockGetPending = getPendingInvitationByEmail as jest.Mock;
const mockAccept = acceptInvitation as jest.Mock;

const kindeData = { id: 'user-1', email: 'ana@example.com', firstName: 'Ana', lastName: 'López' };

const staffRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'staff-1',
  name: 'Ana López',
  position: 'Asistente',
  email: 'ana@example.com',
  isActive: true,
  tenantId: 'tenant-1',
  ...overrides,
});

const dbUser = (staff: unknown[] | null) => ({
  id: 'user-1',
  email: 'ana@example.com',
  firstName: 'Ana',
  lastName: 'López',
  name: 'Ana López',
  isActive: true,
  tenantId: staff === null ? null : 'tenant-1',
  tenant: staff === null ? null : { id: 'tenant-1', name: 'Clínica', tenantSubscription: null, staff },
  createdAt: new Date(),
  updatedAt: new Date(),
});

describe('clinic access resolved with the user query', () => {
  let consoleSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockGetPending.mockResolvedValue(null);
  });

  afterEach(() => consoleSpy.mockRestore());

  it('loads the staff row of the user inside the existing tenant query', async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser([staffRow()]) as any);

    await findOrCreateUser(kindeData);

    expect(prismaMock.user.findUnique).toHaveBeenCalledTimes(1);
    const args = prismaMock.user.findUnique.mock.calls[0][0] as any;
    expect(args.include.tenant.include.staff.where).toEqual({ userId: 'user-1' });
  });

  it('grants access to active staff without any extra query', async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser([staffRow()]) as any);

    const user = await findOrCreateUser(kindeData);

    expect(user.clinicAccess).toEqual({
      staff: staffRow(),
      isOwner: null,
      denied: null,
    });
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.staff.findUnique).not.toHaveBeenCalled();
  });

  it('keeps the staff rows out of the tenant object', async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser([staffRow()]) as any);

    const user = await findOrCreateUser(kindeData);

    expect(user.tenant).not.toHaveProperty('staff');
  });

  it('denies a user whose staff row is inactive', async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser([staffRow({ isActive: false })]) as any);
    prismaMock.user.findFirst.mockResolvedValue({ id: 'owner-1' } as any);

    const user = await findOrCreateUser(kindeData);

    expect(user.clinicAccess?.denied).toBe('INACTIVE');
    expect(user.clinicAccess?.isOwner).toBe(false);
  });

  it('denies a user linked to the clinic without a staff row who is not the owner', async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser([]) as any);
    prismaMock.user.findFirst.mockResolvedValue({ id: 'owner-1' } as any);

    const user = await findOrCreateUser(kindeData);

    expect(user.clinicAccess).toEqual({ staff: null, isOwner: false, denied: 'REMOVED' });
  });

  it('grants access to the owner without a staff row', async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser([]) as any);
    prismaMock.user.findFirst.mockResolvedValue({ id: 'user-1' } as any);

    const user = await findOrCreateUser(kindeData);

    expect(user.clinicAccess).toEqual({ staff: null, isOwner: true, denied: null });
    expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
  });

  it('never locks out the owner, even with an inactive staff row', async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser([staffRow({ isActive: false })]) as any);
    prismaMock.user.findFirst.mockResolvedValue({ id: 'user-1' } as any);

    const user = await findOrCreateUser(kindeData);

    expect(user.clinicAccess?.denied).toBeNull();
    expect(user.clinicAccess?.isOwner).toBe(true);
  });

  it('does not evaluate access for users without a clinic', async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser(null) as any);

    const user = await findOrCreateUser(kindeData);

    expect(user.clinicAccess).toEqual({ staff: null, isOwner: null, denied: null });
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
  });

  it('restores access once the staff row is active again', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'owner-1' } as any);
    prismaMock.user.findUnique.mockResolvedValueOnce(dbUser([staffRow({ isActive: false })]) as any);
    prismaMock.user.findUnique.mockResolvedValueOnce(dbUser([staffRow({ isActive: true })]) as any);

    const before = await findOrCreateUser(kindeData);
    const after = await findOrCreateUser(kindeData);

    expect(before.clinicAccess?.denied).toBe('INACTIVE');
    expect(after.clinicAccess?.denied).toBeNull();
  });

  it('auto-accepts a new invitation for a removed user still linked to the clinic', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'owner-1' } as any);
    prismaMock.user.findUnique.mockResolvedValueOnce(dbUser([]) as any);
    prismaMock.user.findUnique.mockResolvedValueOnce(dbUser([staffRow({ id: 'staff-2' })]) as any);
    mockGetPending.mockResolvedValue({ id: 'inv-1', token: 'tok-1', staff: { id: 'staff-2' } });
    mockAccept.mockResolvedValue({ success: true, staffId: 'staff-2' });

    const user = await findOrCreateUser(kindeData);

    expect(mockAccept).toHaveBeenCalledWith('tok-1', 'user-1');
    expect(user.clinicAccess?.denied).toBeNull();
    expect(user.clinicAccess?.staff?.id).toBe('staff-2');
  });

  it('findUserById resolves the same access for routes that read the session directly', async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser([staffRow({ isActive: false })]) as any);
    prismaMock.user.findFirst.mockResolvedValue({ id: 'owner-1' } as any);

    const user = await findUserById('user-1');

    expect(user?.clinicAccess?.denied).toBe('INACTIVE');
    expect(user?.tenant).not.toHaveProperty('staff');
  });
});
