/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';
import { POST as openDrawer } from '@/app/api/caja/open/route';
import { POST as closeDrawer } from '@/app/api/caja/close/route';

jest.mock('@/lib/auth', () => ({
  requireAuth: jest.fn(),
}));

jest.mock('@/lib/plan-limits', () => ({
  checkCashRegisterLimit: jest.fn(),
  checkShiftManagementAccess: jest.fn(),
}));

import { requireAuth } from '@/lib/auth';
import { checkCashRegisterLimit, checkShiftManagementAccess } from '@/lib/plan-limits';

const TENANT_ID = 'tenant-1';

const jsonRequest = (body: Record<string, unknown>): Request =>
  ({ json: () => Promise.resolve(body) }) as unknown as Request;

const movements = (rows: Array<[string, number]>) =>
  rows.map(([type, amount]) => ({ type, _sum: { amount } }));

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  (requireAuth as jest.Mock).mockResolvedValue({
    user: { id: 'user-1' },
    tenant: { id: TENANT_ID },
  });
  (checkCashRegisterLimit as jest.Mock).mockResolvedValue({ canAdd: true, current: 0, limit: -1 });
  (checkShiftManagementAccess as jest.Mock).mockResolvedValue(false);
  prismaMock.$transaction.mockImplementation(async (callback: any) => callback(prismaMock));
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('POST /api/caja/open (#316)', () => {
  it('refuses a second open drawer in the same location', async () => {
    prismaMock.cashDrawer.findFirst.mockResolvedValue({ id: 'drawer-1', status: 'OPEN' } as any);

    const response = await openDrawer(
      jsonRequest({ tenantId: TENANT_ID, locationId: 'location-1', initialAmount: 500 })
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: 'Ya hay una caja abierta en esta ubicación. Ciérrala antes de abrir otra.',
      code: 'DRAWER_ALREADY_OPEN',
      drawerId: 'drawer-1',
    });
    expect(prismaMock.cashDrawer.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, locationId: 'location-1', status: 'OPEN' },
      select: { id: true },
    });
    expect(prismaMock.cashDrawer.create).not.toHaveBeenCalled();
  });

  it('treats drawers without location as one group', async () => {
    prismaMock.cashDrawer.findFirst.mockResolvedValue({ id: 'drawer-1', status: 'OPEN' } as any);

    const response = await openDrawer(jsonRequest({ tenantId: TENANT_ID, initialAmount: 500 }));

    expect(response.status).toBe(409);
    expect(prismaMock.cashDrawer.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, locationId: null, status: 'OPEN' },
      select: { id: true },
    });
  });

  it('opens the drawer when the location has none open', async () => {
    prismaMock.cashDrawer.findFirst.mockResolvedValue(null);
    prismaMock.cashDrawer.create.mockResolvedValue({ id: 'drawer-2', status: 'OPEN' } as any);

    const response = await openDrawer(
      jsonRequest({ tenantId: TENANT_ID, locationId: 'location-2', initialAmount: 500 })
    );

    expect(response.status).toBe(201);
    expect(prismaMock.cashDrawer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: TENANT_ID, locationId: 'location-2', initialAmount: 500 }),
      })
    );
  });

  it('keeps answering 402 when the plan limit is reached', async () => {
    (checkCashRegisterLimit as jest.Mock).mockResolvedValue({ canAdd: false, current: 1, limit: 1 });

    const response = await openDrawer(
      jsonRequest({ tenantId: TENANT_ID, locationId: 'location-1', initialAmount: 500 })
    );

    expect(response.status).toBe(402);
    expect(prismaMock.cashDrawer.create).not.toHaveBeenCalled();
  });
});

describe('POST /api/caja/close (#316)', () => {
  const drawer = {
    id: 'drawer-1',
    tenantId: TENANT_ID,
    locationId: 'location-1',
    status: 'OPEN',
    initialAmount: 500,
    openedAt: new Date('2026-12-21T15:00:00.000Z'),
  };

  beforeEach(() => {
    prismaMock.cashDrawer.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.cashDrawer.findFirst.mockResolvedValue(drawer as any);
    prismaMock.cashDrawer.update.mockImplementation((async ({ data }: any) => ({ ...drawer, ...data })) as any);
    prismaMock.cashShift.findMany.mockResolvedValue([]);
    prismaMock.cashShift.update.mockResolvedValue({} as any);
  });

  it('computes the expected amount from the movements of that drawer only', async () => {
    prismaMock.cashTransaction.groupBy.mockResolvedValue(
      movements([
        ['SALE_CASH', 1200.1],
        ['DEPOSIT', 100.2],
        ['WITHDRAWAL', 300],
        ['REFUND_CASH', 50],
      ]) as any
    );

    const response = await closeDrawer(
      jsonRequest({ tenantId: TENANT_ID, drawerId: 'drawer-1', finalAmount: 1450.3 })
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(prismaMock.cashTransaction.groupBy).toHaveBeenCalledWith({
      by: ['type'],
      where: { drawerId: 'drawer-1' },
      _sum: { amount: true },
    });
    // 500 + 1200.10 + 100.20 - 300 - 50
    expect(body.expectedAmount).toBe(1450.3);
    expect(body.difference).toBe(0);
    expect(prismaMock.cashDrawer.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'drawer-1' },
        data: expect.objectContaining({
          status: 'CLOSED',
          finalAmount: 1450.3,
          expectedAmount: 1450.3,
          difference: 0,
          closedById: 'user-1',
        }),
      })
    );
  });

  it('does not add up the cash sales of the location by time window', async () => {
    prismaMock.cashTransaction.groupBy.mockResolvedValue(movements([['SALE_CASH', 200]]) as any);
    // Sales charged on the other drawer of the same location.
    prismaMock.salePayment.aggregate.mockResolvedValue({ _sum: { amount: 9000 } } as any);

    const response = await closeDrawer(
      jsonRequest({ tenantId: TENANT_ID, drawerId: 'drawer-1', finalAmount: 700 })
    );
    const body = await response.json();

    expect(body.expectedAmount).toBe(700);
    expect(body.difference).toBe(0);
    expect(prismaMock.salePayment.aggregate).not.toHaveBeenCalled();
  });

  it('reports a shortage when the counted cash is below the expected amount', async () => {
    prismaMock.cashTransaction.groupBy.mockResolvedValue(movements([['SALE_CASH', 200]]) as any);

    const response = await closeDrawer(
      jsonRequest({ tenantId: TENANT_ID, drawerId: 'drawer-1', finalAmount: 650 })
    );
    const body = await response.json();

    expect(body.expectedAmount).toBe(700);
    expect(body.difference).toBe(-50);
  });

  it('closes the active shift with the expected balance of its own movements', async () => {
    prismaMock.cashShift.findMany.mockResolvedValue([
      { id: 'shift-2', drawerId: 'drawer-1', status: 'ACTIVE', startingBalance: 900 },
    ] as any);
    prismaMock.cashTransaction.groupBy.mockImplementation((async ({ where }: any) =>
      where.shiftId
        ? movements([['SALE_CASH', 300]])
        : movements([['SALE_CASH', 700]])) as any);

    const response = await closeDrawer(
      jsonRequest({ tenantId: TENANT_ID, drawerId: 'drawer-1', finalAmount: 1200 })
    );
    const body = await response.json();

    expect(body.expectedAmount).toBe(1200);
    expect(body.closedShiftsCount).toBe(1);
    expect(prismaMock.cashTransaction.groupBy).toHaveBeenCalledWith({
      by: ['type'],
      where: { shiftId: 'shift-2' },
      _sum: { amount: true },
    });
    expect(prismaMock.cashShift.update).toHaveBeenCalledWith({
      where: { id: 'shift-2' },
      data: expect.objectContaining({
        status: 'ENDED',
        endingBalance: 1200,
        expectedBalance: 1200, // 900 + 300, not the drawer's 500 + 700 by coincidence of totals
        difference: 0,
      }),
    });
  });

  it('answers 400 when the drawer is not open', async () => {
    // Closed already, of another clinic, or closed by a request that won the race
    prismaMock.cashDrawer.updateMany.mockResolvedValue({ count: 0 } as any);

    const response = await closeDrawer(
      jsonRequest({ tenantId: TENANT_ID, drawerId: 'drawer-1', finalAmount: 700 })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'No se encontró la caja especificada o ya está cerrada',
    });
    expect(prismaMock.cashTransaction.groupBy).not.toHaveBeenCalled();
    expect(prismaMock.cashDrawer.update).not.toHaveBeenCalled();
    expect(prismaMock.cashShift.update).not.toHaveBeenCalled();
  });

  it('claims the open drawer of the clinic before adding up its movements', async () => {
    prismaMock.cashTransaction.groupBy.mockResolvedValue(movements([['SALE_CASH', 200]]) as any);

    await closeDrawer(jsonRequest({ tenantId: TENANT_ID, drawerId: 'drawer-1', finalAmount: 700 }));

    expect(prismaMock.cashDrawer.updateMany).toHaveBeenCalledWith({
      where: { id: 'drawer-1', tenantId: TENANT_ID, status: 'OPEN' },
      data: { status: 'CLOSED', closedAt: expect.any(Date), closedById: 'user-1' },
    });

    // The claim takes the row first: a movement or a second close that arrives
    // later waits for it and then finds the drawer closed.
    const order = (mock: unknown) => (mock as jest.Mock).mock.invocationCallOrder[0];
    expect(order(prismaMock.cashDrawer.updateMany)).toBeLessThan(order(prismaMock.cashDrawer.findFirst));
    expect(order(prismaMock.cashDrawer.updateMany)).toBeLessThan(order(prismaMock.cashTransaction.groupBy));
    expect(order(prismaMock.cashTransaction.groupBy)).toBeLessThan(order(prismaMock.cashDrawer.update));
  });

  it('claims, reads and writes inside the same transaction', async () => {
    prismaMock.cashTransaction.groupBy.mockResolvedValue(movements([['SALE_CASH', 200]]) as any);
    // Outside a transaction none of the queries may run
    prismaMock.$transaction.mockImplementation(async () => null);

    const response = await closeDrawer(
      jsonRequest({ tenantId: TENANT_ID, drawerId: 'drawer-1', finalAmount: 700 })
    );

    expect(response.status).toBe(400);
    expect(prismaMock.cashDrawer.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.cashDrawer.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.cashTransaction.groupBy).not.toHaveBeenCalled();
  });

  it('reads the opening amount with the clinic of the session', async () => {
    prismaMock.cashTransaction.groupBy.mockResolvedValue(movements([]) as any);

    await closeDrawer(jsonRequest({ tenantId: TENANT_ID, drawerId: 'drawer-1', finalAmount: 500 }));

    expect(prismaMock.cashDrawer.findFirst).toHaveBeenCalledWith({
      where: { id: 'drawer-1', tenantId: TENANT_ID },
      select: { id: true, initialAmount: true },
    });
  });
});
