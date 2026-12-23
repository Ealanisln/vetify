/**
 * @jest-environment node
 *
 * Issue #321: "Próximos a Vencer" counted one product while the Vencimientos
 * tab said there were none, because the tab was fed with low-stock products.
 */

jest.mock('@/lib/prisma', () => ({
  prisma: {
    inventoryItem: { findMany: jest.fn() },
  },
}));

import { prisma } from '@/lib/prisma';
import { EXPIRING_SOON_DAYS, getExpiringItems } from '@/lib/inventory-expiration';

const findMany = prisma.inventoryItem.findMany as jest.Mock;

describe('getExpiringItems (#321)', () => {
  const now = new Date('2026-12-21T18:00:00.000Z');

  beforeEach(() => {
    jest.clearAllMocks();
    findMany.mockResolvedValue([]);
  });

  it('uses the same 30-day window as the "Próximos a Vencer" card', () => {
    expect(EXPIRING_SOON_DAYS).toBe(30);
  });

  it('asks for active products of the clinic that expire within the window', async () => {
    await getExpiringItems('tenant-1', now);

    const { where, orderBy } = findMany.mock.calls[0][0];
    expect(where.tenantId).toBe('tenant-1');
    expect(where.status).toBe('ACTIVE');
    expect(where.expirationDate.lte).toEqual(new Date('2027-01-20T18:00:00.000Z'));
    // Already expired products stay in the list: there is no lower bound.
    expect(where.expirationDate.gte).toBeUndefined();
    expect(orderBy).toEqual({ expirationDate: 'asc' });
  });

  it('does not depend on the stock level', async () => {
    await getExpiringItems('tenant-1', now);

    const { where } = findMany.mock.calls[0][0];
    expect(where.minStock).toBeUndefined();
    expect(where.quantity).toBeUndefined();
  });

  it('returns plain numbers and ISO dates', async () => {
    findMany.mockResolvedValue([
      {
        id: 'item-1',
        name: 'Vacuna Rabia',
        quantity: { toString: () => '40.00' },
        batchNumber: 'L-01',
        expirationDate: new Date('2027-01-05T00:00:00.000Z'),
      },
    ]);

    await expect(getExpiringItems('tenant-1', now)).resolves.toEqual([
      {
        id: 'item-1',
        name: 'Vacuna Rabia',
        quantity: 40,
        batchNumber: 'L-01',
        expirationDate: '2027-01-05T00:00:00.000Z',
      },
    ]);
  });
});
