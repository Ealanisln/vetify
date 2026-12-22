/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';
import { POST as endShift } from '@/app/api/caja/shifts/end/route';
import { POST as handoffShift } from '@/app/api/caja/shifts/handoff/route';

// Ending or handing off a shift summed its movements as plain floats, so an
// exact count could be stored with a difference like 5.7e-14 and reported as a
// surplus or a shortage. Both now round like the drawer close does.

jest.mock('@kinde-oss/kinde-auth-nextjs/server', () => ({
  getKindeServerSession: () => ({ getUser: async () => ({ id: 'user-1' }) }),
}));

jest.mock('@/lib/db/queries/users', () => ({
  findUserById: jest.fn().mockResolvedValue({ id: 'user-1', tenantId: 'tenant-1' }),
}));

jest.mock('@/lib/plan-limits', () => ({
  checkShiftManagementAccess: jest.fn().mockResolvedValue(true),
}));

const jsonRequest = (body: unknown) => ({ json: () => Promise.resolve(body) }) as any;

const movements = (rows: Array<[string, number]>) =>
  rows.map(([type, amount]) => ({ type, _sum: { amount } }));

// 100.1 + 200.2 is 300.29999999999995 and 0.1 + 0.2 is 0.30000000000000004 as floats
const NOISY_MOVEMENTS: Array<[string, number]> = [
  ['SALE_CASH', 200.2],
  ['DEPOSIT', 0.1],
  ['ADJUSTMENT_IN', 0.2],
  ['WITHDRAWAL', 50.05],
  ['REFUND_CASH', 10.01],
];
// 100.1 + (200.2 + 0.1 + 0.2) - (50.05 + 10.01)
const EXPECTED = 240.54;

const shift = {
  id: 'shift-1',
  tenantId: 'tenant-1',
  drawerId: 'drawer-1',
  cashierId: 'staff-1',
  status: 'ACTIVE',
  startingBalance: 100.1,
};

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  prismaMock.$transaction.mockImplementation(async (callback: any) => callback(prismaMock));
  prismaMock.cashTransaction.groupBy.mockResolvedValue(movements(NOISY_MOVEMENTS) as any);
  prismaMock.cashShift.update.mockImplementation((async ({ data }: any) => ({ ...shift, ...data })) as any);
  prismaMock.cashShift.create.mockResolvedValue({ id: 'shift-2' } as any);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('POST /api/caja/shifts/end', () => {
  beforeEach(() => {
    prismaMock.cashShift.findFirst.mockResolvedValue(shift as any);
  });

  it('stores no difference when the count matches to the cent', async () => {
    const response = await endShift(jsonRequest({ shiftId: 'shift-1', endingBalance: EXPECTED }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.reconciliation).toEqual({
      startingBalance: 100.1,
      totalIncome: 200.5,
      totalExpenses: 60.06,
      netTotal: 140.44,
      expectedBalance: EXPECTED,
      actualBalance: EXPECTED,
      difference: 0,
      status: 'exact',
    });
    expect(prismaMock.cashShift.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'shift-1' },
        data: expect.objectContaining({
          status: 'ENDED',
          endingBalance: EXPECTED,
          expectedBalance: EXPECTED,
          difference: 0,
        }),
      })
    );
  });

  it('reports a shortage rounded to cents', async () => {
    const response = await endShift(jsonRequest({ shiftId: 'shift-1', endingBalance: 240.24 }));
    const { reconciliation } = await response.json();

    expect(reconciliation.difference).toBe(-0.3);
    expect(reconciliation.status).toBe('shortage');
  });

  it('reports a surplus rounded to cents', async () => {
    const response = await endShift(jsonRequest({ shiftId: 'shift-1', endingBalance: 240.84 }));
    const { reconciliation } = await response.json();

    expect(reconciliation.difference).toBe(0.3);
    expect(reconciliation.status).toBe('surplus');
  });

  it('sums the movements of that shift only', async () => {
    await endShift(jsonRequest({ shiftId: 'shift-1', endingBalance: EXPECTED }));

    expect(prismaMock.cashTransaction.groupBy).toHaveBeenCalledWith({
      by: ['type'],
      where: { shiftId: 'shift-1' },
      _sum: { amount: true },
    });
  });
});

describe('POST /api/caja/shifts/handoff', () => {
  beforeEach(() => {
    prismaMock.cashShift.findFirst.mockImplementation((async ({ where }: any) =>
      where.id === 'shift-1' ? shift : null) as any);
    prismaMock.staff.findFirst.mockResolvedValue({ id: 'staff-2', isActive: true } as any);
  });

  const handoff = (countedBalance: number) =>
    handoffShift(jsonRequest({ shiftId: 'shift-1', newCashierId: 'staff-2', countedBalance }));

  it('stores no difference when the count matches to the cent', async () => {
    const response = await handoff(EXPECTED);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.reconciliation).toEqual({
      startingBalance: 100.1,
      totalIncome: 200.5,
      totalExpenses: 60.06,
      netTotal: 140.44,
      expectedBalance: EXPECTED,
      countedBalance: EXPECTED,
      difference: 0,
      status: 'exact',
    });
    expect(prismaMock.cashShift.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'HANDED_OFF',
          expectedBalance: EXPECTED,
          difference: 0,
        }),
      })
    );
    // The next shift starts with the cash that was counted
    expect(prismaMock.cashShift.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ cashierId: 'staff-2', startingBalance: EXPECTED }),
      })
    );
  });

  it('reports a shortage rounded to cents', async () => {
    const { reconciliation } = await (await handoff(240.24)).json();

    expect(reconciliation.difference).toBe(-0.3);
    expect(reconciliation.status).toBe('shortage');
  });
});
