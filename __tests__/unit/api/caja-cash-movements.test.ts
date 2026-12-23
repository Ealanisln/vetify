/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';
import { GET as getTransactions, POST as registerMovement } from '@/app/api/caja/transactions/route';

// Refs #314: cash in and cash out on the open drawer.

jest.mock('@/lib/auth', () => ({
  requireAuth: jest.fn(),
  requirePermission: jest.fn(),
}));

jest.mock('@/lib/tenant-currency', () => ({
  getTenantCurrencyCode: jest.fn().mockResolvedValue('MXN'),
}));

jest.mock('@/lib/tenant-timezone', () => ({
  getTenantTimeZone: jest.fn().mockResolvedValue('America/Mexico_City'),
}));

import { requireAuth, requirePermission } from '@/lib/auth';

const TENANT_ID = 'tenant-1';
const DRAWER_ID = 'drawer-1';

const jsonRequest = (body: unknown): Request =>
  ({ json: () => Promise.resolve(body) }) as unknown as Request;

const movements = (rows: Array<[string, number]>) =>
  rows.map(([type, amount]) => ({ type, _sum: { amount } }));

const validBody = (overrides: Record<string, unknown> = {}) => ({
  drawerId: DRAWER_ID,
  type: 'WITHDRAWAL',
  amount: 200,
  reason: 'Pago a proveedor',
  ...overrides,
});

/** Drawer opened with 500 and the given movements already recorded. */
function openDrawerWith(rows: Array<[string, number]> = []) {
  prismaMock.cashDrawer.updateMany.mockResolvedValue({ count: 1 } as any);
  prismaMock.cashDrawer.findFirst.mockResolvedValue({ id: DRAWER_ID, initialAmount: 500 } as any);
  prismaMock.cashTransaction.groupBy.mockResolvedValue(movements(rows) as any);
  prismaMock.cashShift.findFirst.mockResolvedValue(null);
  prismaMock.cashTransaction.create.mockImplementation((async ({ data }: any) => ({
    id: 'movement-1',
    createdAt: new Date('2026-12-22T18:00:00.000Z'),
    shiftId: null,
    ...data,
  })) as any);
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  (requirePermission as jest.Mock).mockResolvedValue({
    user: { id: 'user-1' },
    tenant: { id: TENANT_ID },
  });
  (requireAuth as jest.Mock).mockResolvedValue({
    user: { id: 'user-1' },
    tenant: { id: TENANT_ID },
  });
  prismaMock.$transaction.mockImplementation(async (callback: any) => callback(prismaMock));
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('POST /api/caja/transactions (#314)', () => {
  it('registers a withdrawal on the open drawer with its reason', async () => {
    openDrawerWith([['SALE_CASH', 300]]);

    const response = await registerMovement(jsonRequest(validBody()));

    expect(response.status).toBe(201);
    expect(prismaMock.cashTransaction.create).toHaveBeenCalledWith({
      data: {
        drawerId: DRAWER_ID,
        amount: 200,
        type: 'WITHDRAWAL',
        description: 'Pago a proveedor',
        relatedId: 'user-1',
        relatedType: 'USER',
      },
    });
    expect(await response.json()).toEqual({
      id: 'movement-1',
      drawerId: DRAWER_ID,
      shiftId: null,
      type: 'WITHDRAWAL',
      amount: 200,
      description: 'Pago a proveedor',
      createdAt: new Date('2026-12-22T18:00:00.000Z'),
      // 500 inicial + 300 de ventas - 200 del retiro
      balance: 600,
    });
  });

  it('registers a deposit and adds it to the balance', async () => {
    openDrawerWith();

    const response = await registerMovement(
      jsonRequest(validBody({ type: 'DEPOSIT', amount: 150.5, reason: '  Cambio de fondo  ' }))
    );

    expect(response.status).toBe(201);
    expect(prismaMock.cashTransaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'DEPOSIT',
        amount: 150.5,
        description: 'Cambio de fondo',
      }),
    });
    expect((await response.json()).balance).toBe(650.5);
  });

  it('links the movement to the active shift of that drawer', async () => {
    openDrawerWith();
    prismaMock.cashShift.findFirst.mockResolvedValue({ id: 'shift-1' } as any);

    const response = await registerMovement(jsonRequest(validBody()));

    expect(response.status).toBe(201);
    expect(prismaMock.cashShift.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, drawerId: DRAWER_ID, status: 'ACTIVE' },
      orderBy: { startedAt: 'desc' },
      select: { id: true },
    });
    expect(prismaMock.cashTransaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ drawerId: DRAWER_ID, shiftId: 'shift-1' }),
    });
  });

  it('only touches an open drawer of the authenticated clinic', async () => {
    openDrawerWith();

    // A tenantId in the body must not widen the scope
    await registerMovement(jsonRequest(validBody({ tenantId: 'other-tenant' })));

    expect(prismaMock.cashDrawer.updateMany).toHaveBeenCalledWith({
      where: { id: DRAWER_ID, tenantId: TENANT_ID, status: 'OPEN' },
      data: { updatedAt: expect.any(Date) },
    });
    expect(prismaMock.cashDrawer.findFirst).toHaveBeenCalledWith({
      where: { id: DRAWER_ID, tenantId: TENANT_ID },
      select: { id: true, initialAmount: true },
    });
    expect(prismaMock.cashTransaction.groupBy).toHaveBeenCalledWith({
      by: ['type'],
      where: { drawerId: DRAWER_ID },
      _sum: { amount: true },
    });
  });

  it('rejects the movement when the drawer is closed or belongs to another clinic', async () => {
    prismaMock.cashDrawer.updateMany.mockResolvedValue({ count: 0 } as any);

    const response = await registerMovement(jsonRequest(validBody()));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'La caja no existe o ya está cerrada. Abre una caja para registrar el movimiento.',
      code: 'DRAWER_NOT_OPEN',
    });
    expect(prismaMock.cashTransaction.create).not.toHaveBeenCalled();
  });

  it.each([
    [0, 'El monto debe ser mayor a cero'],
    [-50, 'El monto debe ser mayor a cero'],
    ['200', 'El monto debe ser un número'],
    [undefined, 'El monto es requerido'],
    [null, 'El monto debe ser un número'],
    [10.555, 'El monto no puede tener más de dos decimales'],
    [100000000, 'El monto es demasiado grande'],
  ])('rejects the amount %p with a 400', async (amount, message) => {
    openDrawerWith();

    const response = await registerMovement(jsonRequest(validBody({ amount })));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: message, code: 'VALIDATION_ERROR' });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock.cashTransaction.create).not.toHaveBeenCalled();
  });

  it.each([
    [{ reason: '' }, 'Escribe el motivo del movimiento'],
    [{ reason: '   ' }, 'Escribe el motivo del movimiento'],
    [{ reason: undefined }, 'Escribe el motivo del movimiento'],
    [{ reason: 'x'.repeat(201) }, 'El motivo no puede tener más de 200 caracteres'],
    [{ type: 'SALE_CASH' }, 'El tipo de movimiento debe ser entrada o salida de efectivo'],
    [{ type: undefined }, 'El tipo de movimiento debe ser entrada o salida de efectivo'],
    [{ drawerId: '' }, 'Indica la caja del movimiento'],
    [{ drawerId: undefined }, 'Indica la caja del movimiento'],
  ])('rejects %p with a 400', async (overrides, message) => {
    openDrawerWith();

    const response = await registerMovement(jsonRequest(validBody(overrides)));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: message, code: 'VALIDATION_ERROR' });
    expect(prismaMock.cashTransaction.create).not.toHaveBeenCalled();
  });

  it('answers 400 when the body is not JSON', async () => {
    const request = {
      json: () => Promise.reject(new SyntaxError('Unexpected end of JSON input')),
    } as unknown as Request;

    const response = await registerMovement(request);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'La solicitud no tiene un formato válido',
      code: 'VALIDATION_ERROR',
    });
  });

  it('rejects a withdrawal larger than the cash in the drawer', async () => {
    // 500 inicial + 300 ventas + 100 entrada - 250 retiro - 50 devolución = 600
    openDrawerWith([
      ['SALE_CASH', 300],
      ['DEPOSIT', 100],
      ['WITHDRAWAL', 250],
      ['REFUND_CASH', 50],
    ]);

    const response = await registerMovement(jsonRequest(validBody({ amount: 600.01 })));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'No se puede retirar $600.01: en la caja hay $600.00.',
      code: 'INSUFFICIENT_CASH',
      available: 600,
    });
    expect(prismaMock.cashTransaction.create).not.toHaveBeenCalled();
  });

  it('allows withdrawing exactly the cash in the drawer', async () => {
    openDrawerWith([['SALE_CASH', 0.1], ['SALE_CASH', 0.2]]);

    const response = await registerMovement(jsonRequest(validBody({ amount: 500.3 })));

    expect(response.status).toBe(201);
    expect((await response.json()).balance).toBe(0);
  });

  it('does not limit a deposit by the cash in the drawer', async () => {
    openDrawerWith();

    const response = await registerMovement(
      jsonRequest(validBody({ type: 'DEPOSIT', amount: 5000 }))
    );

    expect(response.status).toBe(201);
  });

  it('requires permission to operate sales', async () => {
    openDrawerWith();

    await registerMovement(jsonRequest(validBody()));

    expect(requirePermission).toHaveBeenCalledWith('sales', 'write');
  });

  it('answers 403 to a role that cannot operate the drawer', async () => {
    (requirePermission as jest.Mock).mockRejectedValue(
      new Error("Access denied. You don't have permission to write sales.")
    );

    const response = await registerMovement(jsonRequest(validBody()));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'No tienes permisos para registrar movimientos de caja',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('answers 500 without details on an unexpected error', async () => {
    prismaMock.cashDrawer.updateMany.mockRejectedValue(new Error('connection lost'));

    const response = await registerMovement(jsonRequest(validBody()));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Error interno del servidor' });
  });
});

describe('GET /api/caja/transactions?summary=true (#314)', () => {
  const summaryRequest = () =>
    ({ url: `http://localhost/api/caja/transactions?drawerId=${DRAWER_ID}&summary=true` }) as Request;

  beforeEach(() => {
    prismaMock.cashDrawer.findFirst.mockResolvedValue({ id: DRAWER_ID, initialAmount: 500 } as any);
    prismaMock.salePayment.aggregate.mockResolvedValue({ _sum: { amount: 0 } } as any);
    prismaMock.sale.aggregate.mockResolvedValue({ _sum: { total: 300 }, _count: { id: 2 } } as any);
  });

  it('returns the expected cash with entries and withdrawals included', async () => {
    prismaMock.cashTransaction.groupBy.mockResolvedValue(
      movements([
        ['SALE_CASH', 300],
        ['DEPOSIT', 100],
        ['WITHDRAWAL', 250],
      ]) as any
    );

    const response = await getTransactions(summaryRequest());
    const body = await response.json();

    expect(body).toEqual({
      totalSales: 300,
      totalCash: 300,
      totalCard: 0,
      transactionCount: 2,
      totalCashIn: 100,
      totalCashOut: 250,
      expectedCash: 650,
    });
    expect(prismaMock.cashTransaction.groupBy).toHaveBeenCalledWith({
      by: ['type'],
      where: { drawerId: DRAWER_ID },
      _sum: { amount: true },
    });
  });

  it('counts adjustments and refunds in the cash in and cash out totals', async () => {
    prismaMock.cashTransaction.groupBy.mockResolvedValue(
      movements([
        ['SALE_CASH', 300],
        ['ADJUSTMENT_IN', 20],
        ['ADJUSTMENT_OUT', 5],
        ['REFUND_CASH', 40],
      ]) as any
    );

    const body = await (await getTransactions(summaryRequest())).json();

    expect(body.totalCash).toBe(300);
    expect(body.totalCashIn).toBe(20);
    expect(body.totalCashOut).toBe(45);
    expect(body.expectedCash).toBe(775);
  });

  it('returns zeros when there is no drawer', async () => {
    prismaMock.cashDrawer.findFirst.mockResolvedValue(null);

    const body = await (await getTransactions(summaryRequest())).json();

    expect(body).toEqual({
      totalSales: 0,
      totalCash: 0,
      totalCard: 0,
      transactionCount: 0,
      totalCashIn: 0,
      totalCashOut: 0,
      expectedCash: 0,
    });
  });
});

describe('GET /api/caja/transactions (list, #314)', () => {
  it('lists cash movements without a customer and with their reason', async () => {
    prismaMock.cashDrawer.findFirst.mockResolvedValue({ id: DRAWER_ID } as any);
    prismaMock.cashTransaction.findMany.mockResolvedValue([
      {
        id: 'movement-1',
        type: 'WITHDRAWAL',
        amount: 200,
        description: 'Pago a proveedor',
        createdAt: new Date('2026-12-22T18:00:00.000Z'),
        SalePayment: null,
      },
    ] as any);

    const response = await getTransactions({
      url: `http://localhost/api/caja/transactions?drawerId=${DRAWER_ID}`,
    } as Request);

    expect(await response.json()).toEqual([
      {
        id: 'movement-1',
        type: 'WITHDRAWAL',
        amount: 200,
        paymentMethod: 'CASH',
        description: 'Pago a proveedor',
        customerName: '',
        createdAt: new Date('2026-12-22T18:00:00.000Z'),
        status: 'COMPLETED',
        saleId: null,
      },
    ]);
  });
});
