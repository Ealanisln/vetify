/**
 * @jest-environment node
 *
 * Removing or deactivating staff: the removed person's account is unlinked
 * from the clinic, and neither the owner nor the acting user can be removed
 * or deactivated.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../../mocks/prisma';
import { createStaff, deleteStaff, updateStaff } from '@/lib/staff';

const TENANT = 'tenant-1';

const staffRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'staff-1',
  tenantId: TENANT,
  userId: 'user-staff',
  name: 'Ana López',
  position: 'ASSISTANT',
  email: 'ana@example.com',
  isActive: true,
  ...overrides,
});

const counts = (appointments = 0) => ({
  _count: {
    appointments,
    medicalHistories: 0,
    medicalOrders: 0,
    Sale: 0,
    inventoryMovements: 0,
    treatmentRecords: 0,
  },
});

describe('staff removal', () => {
  beforeEach(() => {
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
    // The clinic owner is another user unless a test says otherwise
    prismaMock.user.findFirst.mockResolvedValue({ id: 'user-owner' } as any);
  });

  describe('deleteStaff without related records', () => {
    beforeEach(() => {
      prismaMock.staff.findFirst.mockResolvedValue(staffRow() as any);
      prismaMock.staff.findUnique.mockResolvedValue({ ...staffRow(), ...counts() } as any);
    });

    it('deletes the staff row and unlinks the user and their clinic roles in one transaction', async () => {
      const result = await deleteStaff(TENANT, 'staff-1', { actorUserId: 'user-owner' });

      expect(result).toEqual({ staff: null, isHardDelete: true });
      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaMock.staff.delete).toHaveBeenCalledWith({ where: { id: 'staff-1' } });
      expect(prismaMock.userRole.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-staff', role: { tenantId: TENANT } },
      });
      expect(prismaMock.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'user-staff', tenantId: TENANT },
        data: { tenantId: null },
      });
    });

    it('only deletes the row when the staff member never linked an account', async () => {
      prismaMock.staff.findFirst.mockResolvedValue(staffRow({ userId: null }) as any);

      await deleteStaff(TENANT, 'staff-1', { actorUserId: 'user-owner' });

      expect(prismaMock.staff.delete).toHaveBeenCalled();
      expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
      expect(prismaMock.userRole.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('deleteStaff with related records', () => {
    it('deactivates the row and keeps the account linked so it can be reactivated', async () => {
      prismaMock.staff.findFirst.mockResolvedValue(staffRow() as any);
      prismaMock.staff.findUnique.mockResolvedValue({ ...staffRow(), ...counts(3) } as any);
      prismaMock.staff.update.mockResolvedValue(staffRow({ isActive: false }) as any);

      const result = await deleteStaff(TENANT, 'staff-1', { actorUserId: 'user-owner' });

      expect(result.isHardDelete).toBe(false);
      expect(prismaMock.staff.update.mock.calls[0][0]).toMatchObject({
        where: { id: 'staff-1' },
        data: { isActive: false },
      });
      expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('protected staff rows', () => {
    it('refuses to delete the staff row of the clinic owner', async () => {
      prismaMock.staff.findFirst.mockResolvedValue(staffRow({ userId: 'user-owner' }) as any);

      await expect(
        deleteStaff(TENANT, 'staff-1', { actorUserId: 'user-manager' })
      ).rejects.toThrow('propietario de la clínica');

      expect(prismaMock.staff.delete).not.toHaveBeenCalled();
      expect(prismaMock.staff.update).not.toHaveBeenCalled();
    });

    it('refuses to delete your own staff row', async () => {
      prismaMock.staff.findFirst.mockResolvedValue(staffRow({ userId: 'user-manager' }) as any);

      await expect(
        deleteStaff(TENANT, 'staff-1', { actorUserId: 'user-manager' })
      ).rejects.toThrow('tu propio registro');

      expect(prismaMock.staff.delete).not.toHaveBeenCalled();
    });

    it('refuses to deactivate the owner through an update', async () => {
      prismaMock.staff.findFirst.mockResolvedValue(staffRow({ userId: 'user-owner' }) as any);

      await expect(
        updateStaff(TENANT, 'staff-1', { isActive: false }, { actorUserId: 'user-manager' })
      ).rejects.toThrow('propietario de la clínica');

      expect(prismaMock.staff.update).not.toHaveBeenCalled();
    });

    it('refuses to deactivate yourself through an update', async () => {
      prismaMock.staff.findFirst.mockResolvedValue(staffRow({ userId: 'user-manager' }) as any);

      await expect(
        updateStaff(TENANT, 'staff-1', { isActive: false }, { actorUserId: 'user-manager' })
      ).rejects.toThrow('tu propio registro');

      expect(prismaMock.staff.update).not.toHaveBeenCalled();
    });

    it('still lets the owner edit the rest of their own row', async () => {
      prismaMock.staff.findFirst.mockResolvedValue(staffRow({ userId: 'user-owner' }) as any);
      prismaMock.staff.update.mockResolvedValue(staffRow({ name: 'Nuevo' }) as any);

      await updateStaff(TENANT, 'staff-1', { name: 'Nuevo', isActive: true }, { actorUserId: 'user-owner' });

      expect(prismaMock.staff.update).toHaveBeenCalled();
    });

    it('deactivates and reactivates another staff member', async () => {
      prismaMock.staff.findFirst.mockResolvedValue(staffRow() as any);
      prismaMock.staff.update.mockResolvedValue(staffRow() as any);

      await updateStaff(TENANT, 'staff-1', { isActive: false }, { actorUserId: 'user-owner' });
      await updateStaff(TENANT, 'staff-1', { isActive: true }, { actorUserId: 'user-owner' });

      expect(prismaMock.staff.update).toHaveBeenCalledTimes(2);
      expect(prismaMock.staff.update.mock.calls[1][0].data).toMatchObject({ isActive: true });
    });
  });

  describe('createStaff with the email of a deactivated member', () => {
    it('points to reactivation instead of failing on the unique email', async () => {
      prismaMock.staff.findFirst.mockResolvedValue(staffRow({ isActive: false }) as any);

      await expect(
        createStaff(TENANT, { name: 'Ana López', position: 'ASSISTANT', email: 'ana@example.com' } as any)
      ).rejects.toThrow('Reactívalo');

      expect(prismaMock.staff.create).not.toHaveBeenCalled();
    });
  });
});
