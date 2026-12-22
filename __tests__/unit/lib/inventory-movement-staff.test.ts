/**
 * @jest-environment node
 *
 * Issue #321: "Responsable" was always "-" in the movements list because the
 * movements written when creating or adjusting a product had no staff member.
 */

const tx = {
  inventoryItem: { create: jest.fn(), update: jest.fn() },
  inventoryMovement: { create: jest.fn() },
};

jest.mock('@/lib/prisma', () => ({
  prisma: {
    $transaction: jest.fn((run: (client: typeof tx) => unknown) => run(tx)),
    inventoryItem: { findUniqueOrThrow: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn() },
  },
}));

import { prisma } from '@/lib/prisma';
import { createInventoryItem, updateInventoryItem } from '@/lib/inventory';
import type { InventoryFormData } from '@/types';

const newProduct = { name: 'Amoxicilina', category: 'MEDICINE', quantity: 20 } as InventoryFormData;

describe('inventory movements record who made them (#321)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    tx.inventoryItem.create.mockResolvedValue({ id: 'item-1' });
    tx.inventoryItem.update.mockResolvedValue({ id: 'item-1' });
    (prisma.inventoryItem.findUniqueOrThrow as jest.Mock).mockResolvedValue({ id: 'item-1', quantity: 20 });
    (prisma.inventoryItem.findFirst as jest.Mock).mockResolvedValue({ id: 'item-1' });
    (prisma.inventoryItem.findUnique as jest.Mock).mockResolvedValue({ id: 'item-1' });
  });

  it('stores the staff member on the initial stock movement', async () => {
    await createInventoryItem('tenant-1', newProduct, 'staff-1');

    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: 'PURCHASE_IN', quantity: 20, staffId: 'staff-1' }),
    });
  });

  it('stores the staff member on a manual adjustment', async () => {
    await updateInventoryItem('tenant-1', 'item-1', { quantity: 8 }, 'staff-1');

    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: 'ADJUSTMENT_OUT', quantity: 12, staffId: 'staff-1' }),
    });
  });

  it('leaves the movement without staff when nobody is given', async () => {
    await updateInventoryItem('tenant-1', 'item-1', { quantity: 25 });

    const { data } = tx.inventoryMovement.create.mock.calls[0][0];
    expect(data.type).toBe('ADJUSTMENT_IN');
    expect(data.staffId ?? null).toBeNull();
  });
});
