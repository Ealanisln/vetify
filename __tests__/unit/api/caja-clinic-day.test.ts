/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';
import { GET as getStats } from '@/app/api/caja/stats/route';
import { GET as getTransactions } from '@/app/api/caja/transactions/route';

jest.mock('@/lib/auth', () => ({
  requireAuth: jest.fn(),
}));

jest.mock('@kinde-oss/kinde-auth-nextjs/server', () => ({
  getKindeServerSession: () => ({ getUser: async () => ({ id: 'user-1' }) }),
}));

jest.mock('@/lib/db/queries/users', () => ({
  findUserById: jest.fn(),
}));

import { requireAuth } from '@/lib/auth';
import { findUserById } from '@/lib/db/queries/users';

const TENANT_ID = 'tenant-1';

// 19:00 of Dec 21 in Mexico City: the UTC date is already Dec 22.
const NOW = new Date('2026-12-22T01:00:00.000Z');
const CLINIC_DAY_START = new Date('2026-12-21T06:00:00.000Z');
const CLINIC_DAY_END = new Date('2026-12-22T05:59:59.999Z');

const drawer = {
  id: 'drawer-1',
  tenantId: TENANT_ID,
  status: 'OPEN',
  initialAmount: 500,
  openedAt: new Date('2026-12-20T15:00:00.000Z'),
};

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, advanceTimers: true });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  (requireAuth as jest.Mock).mockResolvedValue({ user: { id: 'user-1' }, tenant: { id: TENANT_ID } });
  (findUserById as jest.Mock).mockResolvedValue({ id: 'user-1', tenantId: TENANT_ID });
  prismaMock.tenant.findUnique.mockResolvedValue({
    countryCode: 'MX',
    tenantSettings: { timezone: 'UTC' },
  } as any);
  prismaMock.cashDrawer.findFirst.mockResolvedValue(drawer as any);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('GET /api/caja/stats (#312)', () => {
  const tx = (type: string, amount: number, createdAt: string) => ({
    type,
    amount,
    createdAt: new Date(createdAt),
  });

  it('counts the income of the clinic day after 18:00 Mexico time', async () => {
    prismaMock.cashTransaction.findMany.mockResolvedValue([
      // Yesterday in the clinic (Dec 20, 17:00): part of the balance, not of today's income.
      tx('SALE_CASH', 100, '2026-12-20T23:00:00.000Z'),
      // Today in the clinic, before the UTC day change (Dec 21, 10:00).
      tx('SALE_CASH', 250, '2026-12-21T16:00:00.000Z'),
      tx('WITHDRAWAL', 50, '2026-12-21T18:00:00.000Z'),
      // Today in the clinic, after the UTC day change (Dec 21, 18:30).
      tx('SALE_CASH', 80, '2026-12-22T00:30:00.000Z'),
    ] as any);

    const response = await getStats();
    const body = await response.json();

    expect(prismaMock.cashTransaction.findMany).toHaveBeenCalledWith({
      where: { drawerId: 'drawer-1' },
    });
    expect(body).toEqual({
      totalIncome: 330,
      totalExpenses: 50,
      netTotal: 280,
      transactionCount: 3,
      // 500 + every movement of the drawer: 100 + 250 - 50 + 80
      currentBalance: 880,
      isDrawerOpen: true,
    });
  });
});

describe('GET /api/caja/transactions?summary=true (#312)', () => {
  it('sums card payments and sales of the clinic day, not of the UTC day', async () => {
    prismaMock.cashTransaction.groupBy.mockResolvedValue([{ type: 'SALE_CASH', _sum: { amount: 430 } }] as any);
    prismaMock.salePayment.aggregate.mockResolvedValue({ _sum: { amount: 900 } } as any);
    prismaMock.sale.aggregate.mockResolvedValue({ _sum: { total: 1330 }, _count: { id: 5 } } as any);

    const response = await getTransactions({
      url: 'http://localhost:3000/api/caja/transactions?summary=true',
    } as Request);
    const body = await response.json();

    expect(body).toMatchObject({ totalSales: 1330, totalCash: 430, totalCard: 900, transactionCount: 5 });

    const cardWhere = (prismaMock.salePayment.aggregate.mock.calls[0][0] as any).where;
    expect(cardWhere.paymentDate).toEqual({ gte: CLINIC_DAY_START, lte: CLINIC_DAY_END });

    const salesWhere = (prismaMock.sale.aggregate.mock.calls[0][0] as any).where;
    expect(salesWhere.createdAt).toEqual({ gte: CLINIC_DAY_START, lte: CLINIC_DAY_END });
  });
});
