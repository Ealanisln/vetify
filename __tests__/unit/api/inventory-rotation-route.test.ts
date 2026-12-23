/**
 * @jest-environment node
 *
 * Issue #321: "Vendido (90d)" must count sales only. Transfers out and expired
 * stock also leave the shelf, but they are not sales.
 */

jest.mock('@kinde-oss/kinde-auth-nextjs/server', () => ({
  getKindeServerSession: () => ({ getUser: async () => ({ id: 'user-1' }) }),
}));

jest.mock('@/app/actions/subscription', () => ({
  checkFeatureAccess: jest.fn().mockResolvedValue(true),
}));

jest.mock('@/lib/db/queries/users', () => ({
  findUserById: jest.fn().mockResolvedValue({ tenant: { id: 'tenant-1' } }),
}));

jest.mock('@/lib/staff-access', () => ({
  staffAccessDeniedResponse: jest.fn(),
}));

jest.mock('@/lib/prisma', () => ({
  prisma: {
    inventoryItem: { findMany: jest.fn(), count: jest.fn() },
  },
}));

import { prisma } from '@/lib/prisma';
import { GET } from '@/app/api/inventory/analytics/rotation/route';

const findMany = prisma.inventoryItem.findMany as jest.Mock;
const count = prisma.inventoryItem.count as jest.Mock;

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

function item(movements: Array<{ type: string; quantity: number; date: Date }>, quantity = 10) {
  return { id: 'item-1', name: 'Vacuna Rabia', category: 'VACCINE', quantity, movements };
}

async function rotationOf(movements: Parameters<typeof item>[0], quantity?: number) {
  findMany.mockResolvedValue([item(movements, quantity)]);
  const response = await GET(new Request('http://localhost:3000/api/inventory/analytics/rotation?daysBack=90'));
  const body = await response.json();
  return body.items[0];
}

describe('GET /api/inventory/analytics/rotation (#321)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    count.mockResolvedValue(1);
  });

  it('counts only sales as sold, as a positive figure', async () => {
    const rotation = await rotationOf([
      { type: 'EXPIRY_OUT', quantity: 4, date: daysAgo(1) },
      { type: 'TRANSFER_OUT', quantity: 5, date: daysAgo(3) },
      { type: 'SALE_OUT', quantity: -10, date: daysAgo(6) },
      { type: 'SALE_OUT', quantity: -2, date: daysAgo(20) },
    ]);

    expect(rotation.totalSold).toBe(12);
  });

  it('measures the days since the last sale from the last sale', async () => {
    const rotation = await rotationOf([
      { type: 'TRANSFER_OUT', quantity: 5, date: daysAgo(1) },
      { type: 'SALE_OUT', quantity: -10, date: daysAgo(6) },
    ]);

    expect(rotation.daysSinceLastSale).toBe(6);
  });

  it('still reports the last movement of any kind', async () => {
    const lastTransfer = daysAgo(1);
    const rotation = await rotationOf([
      { type: 'TRANSFER_OUT', quantity: 5, date: lastTransfer },
      { type: 'SALE_OUT', quantity: -10, date: daysAgo(6) },
    ]);

    expect(new Date(rotation.lastMovementDate).getTime()).toBe(lastTransfer.getTime());
  });

  it('classifies a product that only left by transfer or expiry as not sold', async () => {
    const rotation = await rotationOf([
      { type: 'TRANSFER_OUT', quantity: 5, date: daysAgo(2) },
      { type: 'EXPIRY_OUT', quantity: 3, date: daysAgo(4) },
    ]);

    expect(rotation.totalSold).toBe(0);
    expect(rotation.daysSinceLastSale).toBeNull();
    expect(rotation.abcClassification).toBe('DEAD');
  });

  it('keeps loading the three kinds of output for the last movement', async () => {
    await rotationOf([]);

    const { include } = findMany.mock.calls[0][0];
    expect(include.movements.where.type.in).toEqual(['SALE_OUT', 'TRANSFER_OUT', 'EXPIRY_OUT']);
  });
});
