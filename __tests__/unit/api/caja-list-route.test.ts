/**
 * @jest-environment node
 */

// GET /api/caja through the real route handler, with prisma, the session and
// the plan limits mocked. Refs #315: the screen needs the last closed drawer
// to keep the closing summary visible.

import { prismaMock } from '../../mocks/prisma';

jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  requireAuth: jest.fn(),
}));

jest.mock('@/lib/plan-limits', () => ({
  checkCashRegisterLimit: jest.fn(),
}));

import { GET } from '@/app/api/caja/route';
import { requireAuth } from '@/lib/auth';
import { checkCashRegisterLimit } from '@/lib/plan-limits';

function getRequest(query = '') {
  return new Request(`http://localhost/api/caja${query}`);
}

const closedDrawer = {
  id: 'drawer-closed',
  tenantId: 'tenant-1',
  status: 'CLOSED',
  openedAt: new Date('2026-12-21T15:00:00Z'),
  closedAt: new Date('2026-12-22T01:00:00Z'),
  initialAmount: 1000,
  finalAmount: 1900,
  expectedAmount: 1928,
  difference: -28,
  openedBy: { id: 'u1', name: 'Ana' },
  closedBy: { id: 'u1', name: 'Ana' },
  location: null,
};

describe('GET /api/caja', () => {
  beforeEach(() => {
    (requireAuth as jest.Mock).mockResolvedValue({ tenant: { id: 'tenant-1' }, user: { id: 'u1' } });
    (checkCashRegisterLimit as jest.Mock).mockResolvedValue({ limit: 1, current: 0, remaining: 1, canAdd: true });
    prismaMock.cashDrawer.findMany.mockResolvedValue([] as never);
  });

  it('lists only open drawers by default, newest opening first and without a cap', async () => {
    await GET(getRequest());

    const args = prismaMock.cashDrawer.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ tenantId: 'tenant-1', status: 'OPEN' });
    expect(args.orderBy).toEqual({ openedAt: 'desc' });
    expect(args.take).toBeUndefined();
  });

  it('returns the most recently closed drawer with status=CLOSED&limit=1', async () => {
    prismaMock.cashDrawer.findMany.mockResolvedValue([closedDrawer] as never);

    const res = await GET(getRequest('?status=CLOSED&limit=1'));
    const body = await res.json();

    const args = prismaMock.cashDrawer.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ tenantId: 'tenant-1', status: 'CLOSED' });
    expect(args.orderBy).toEqual({ closedAt: 'desc' });
    expect(args.take).toBe(1);

    expect(body.drawers).toHaveLength(1);
    expect(body.drawers[0]).toMatchObject({
      id: 'drawer-closed',
      expectedAmount: 1928,
      finalAmount: 1900,
      difference: -28,
      closedBy: { name: 'Ana' },
    });
  });

  it('keeps a zero count and a zero difference instead of turning them into null', async () => {
    prismaMock.cashDrawer.findMany.mockResolvedValue([
      { ...closedDrawer, finalAmount: 0, expectedAmount: 0, difference: 0 },
    ] as never);

    const res = await GET(getRequest('?status=CLOSED&limit=1'));
    const body = await res.json();

    expect(body.drawers[0]).toMatchObject({ finalAmount: 0, expectedAmount: 0, difference: 0 });
  });

  it.each(['0', '-3', 'abc', '1.5'])('ignores an invalid limit (%s)', async (limit) => {
    await GET(getRequest(`?limit=${limit}`));

    expect(prismaMock.cashDrawer.findMany.mock.calls[0][0].take).toBeUndefined();
  });

  it('caps the limit at 100', async () => {
    await GET(getRequest('?status=ALL&limit=5000'));

    expect(prismaMock.cashDrawer.findMany.mock.calls[0][0].take).toBe(100);
  });
});
