/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';
import { createSale, getSalesStats, SaleValidationError } from '@/lib/sales';
import type { SaleFormData } from '@/types';

jest.mock('@/lib/webhooks', () => ({
  triggerWebhookEvent: jest.fn(),
}));

const TENANT_ID = 'tenant-1';
const USER_ID = 'user-1';
const LOCATION_ID = 'location-1';

const productLine = (overrides: Record<string, unknown> = {}) => ({
  type: 'product' as const,
  itemId: 'item-1',
  description: 'Vacuna antirrábica',
  quantity: 1,
  unitPrice: 100,
  discount: 0,
  total: 100,
  ...overrides,
});

const serviceLine = (overrides: Record<string, unknown> = {}) => ({
  type: 'service' as const,
  serviceId: 'service-1',
  description: 'Consulta general',
  quantity: 1,
  unitPrice: 300,
  discount: 0,
  total: 300,
  ...overrides,
});

const saleInput = (overrides: Record<string, unknown> = {}): SaleFormData =>
  ({
    customerId: 'customer-1',
    locationId: LOCATION_ID,
    items: [productLine()],
    tax: 0,
    paymentMethod: 'CASH',
    amountPaid: 100,
    notes: '',
    ...overrides,
  }) as unknown as SaleFormData;

const openDrawer = (overrides: Record<string, unknown> = {}) => ({
  id: 'drawer-1',
  tenantId: TENANT_ID,
  locationId: LOCATION_ID,
  status: 'OPEN',
  initialAmount: 500,
  openedAt: new Date(),
  ...overrides,
});

/**
 * Minimal stand-in for the database: one tenant, its open drawers, active
 * shifts and stock. Query mocks honour the filters that matter to these tests.
 */
function setupDatabase({
  drawers = [openDrawer()],
  shifts = [] as any[],
  stock = [{ id: 'item-1', tenantId: TENANT_ID, name: 'Vacuna antirrábica', quantity: 100 }],
  countryCode = 'MX',
}: {
  drawers?: any[];
  shifts?: any[];
  stock?: any[];
  countryCode?: string;
} = {}) {
  prismaMock.$transaction.mockImplementation(async (callback: any) => callback(prismaMock));

  prismaMock.tenant.findUnique.mockResolvedValue({
    countryCode,
    tenantSettings: { timezone: 'UTC' },
  } as any);

  prismaMock.cashDrawer.findFirst.mockImplementation((async ({ where }: any = {}) => {
    const matches = drawers.filter(
      (d) =>
        d.tenantId === where.tenantId &&
        (!where.status || d.status === where.status) &&
        (!where.locationId || d.locationId === where.locationId) &&
        (!where.id || d.id === where.id) &&
        (!where.openedAt?.gte || d.openedAt >= where.openedAt.gte) &&
        (!where.openedAt?.lt || d.openedAt < where.openedAt.lt)
    );
    return matches.sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime())[0] ?? null;
  }) as any);

  prismaMock.cashShift.findFirst.mockImplementation((async ({ where }: any = {}) => {
    return (
      shifts.find(
        (s) =>
          s.tenantId === where.tenantId &&
          s.status === where.status &&
          (!where.drawerId || s.drawerId === where.drawerId)
      ) ?? null
    );
  }) as any);

  prismaMock.inventoryItem.findMany.mockImplementation((async ({ where }: any = {}) => {
    return stock.filter((s) => s.tenantId === where.tenantId && where.id.in.includes(s.id));
  }) as any);

  prismaMock.inventoryItem.updateMany.mockImplementation((async ({ where, data }: any) => {
    const item = stock.find((s) => s.id === where.id && s.tenantId === where.tenantId);
    if (!item || item.quantity < where.quantity.gte) return { count: 0 };
    item.quantity -= data.quantity.decrement;
    return { count: 1 };
  }) as any);

  prismaMock.sale.create.mockResolvedValue({ id: 'sale-1', saleNumber: 'N-1' } as any);
  prismaMock.sale.update.mockResolvedValue({ id: 'sale-1' } as any);
  prismaMock.saleItem.create.mockResolvedValue({} as any);
  prismaMock.inventoryMovement.create.mockResolvedValue({} as any);
  prismaMock.cashTransaction.create.mockResolvedValue({ id: 'cash-tx-1' } as any);
  prismaMock.salePayment.create.mockResolvedValue({} as any);
  prismaMock.sale.findUniqueOrThrow.mockResolvedValue({
    id: 'sale-1',
    saleNumber: 'N-1',
    status: 'PENDING',
    items: [],
    payments: [],
  } as any);

  return { stock };
}

describe('createSale', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('cash drawer and shift linkage (#316)', () => {
    it('links the cash movement to the open drawer and to its active shift', async () => {
      setupDatabase({
        shifts: [
          { id: 'shift-1', tenantId: TENANT_ID, drawerId: 'drawer-1', cashierId: 'staff-9', status: 'ACTIVE' },
        ],
      });

      await createSale(TENANT_ID, USER_ID, saleInput());

      expect(prismaMock.cashTransaction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          drawerId: 'drawer-1',
          shiftId: 'shift-1',
          amount: 100,
          type: 'SALE_CASH',
          relatedId: 'sale-1',
          relatedType: 'SALE',
        }),
      });
      expect(prismaMock.sale.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ staffId: 'staff-9' }),
      });
    });

    it('does not borrow the shift of another drawer', async () => {
      setupDatabase({
        shifts: [
          { id: 'shift-other', tenantId: TENANT_ID, drawerId: 'drawer-2', cashierId: 'staff-2', status: 'ACTIVE' },
        ],
      });

      await createSale(TENANT_ID, USER_ID, saleInput());

      const cashData = prismaMock.cashTransaction.create.mock.calls[0][0].data as any;
      expect(cashData.drawerId).toBe('drawer-1');
      expect(cashData.shiftId ?? null).toBeNull();
      expect(prismaMock.sale.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ staffId: null }),
      });
    });

    it('picks the open drawer in a defined order', async () => {
      setupDatabase();

      await createSale(TENANT_ID, USER_ID, saleInput());

      const drawerQuery = prismaMock.cashDrawer.findFirst.mock.calls[0][0] as any;
      expect(drawerQuery.orderBy).toEqual([{ openedAt: 'desc' }, { id: 'asc' }]);
      expect(drawerQuery.where).toMatchObject({
        tenantId: TENANT_ID,
        locationId: LOCATION_ID,
        status: 'OPEN',
      });
    });

    it('records the cashier of the active shift on a card sale without a cash movement', async () => {
      setupDatabase({
        shifts: [
          { id: 'shift-1', tenantId: TENANT_ID, drawerId: 'drawer-1', cashierId: 'staff-9', status: 'ACTIVE' },
        ],
      });

      await createSale(TENANT_ID, USER_ID, saleInput({ paymentMethod: 'CREDIT_CARD' }));

      expect(prismaMock.cashTransaction.create).not.toHaveBeenCalled();
      expect(prismaMock.sale.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ staffId: 'staff-9' }),
      });
    });
  });

  describe('open drawer across the UTC day change (#312)', () => {
    it('accepts a cash sale at 18:05 Mexico time on a drawer opened at 09:00', async () => {
      // 2026-12-22T00:05Z is 18:05 of Dec 21 in Mexico City: the UTC day already changed.
      jest.useFakeTimers({ now: new Date('2026-12-22T00:05:00.000Z'), advanceTimers: true });
      setupDatabase({ drawers: [openDrawer({ openedAt: new Date('2026-12-21T15:00:00.000Z') })] });

      await expect(createSale(TENANT_ID, USER_ID, saleInput())).resolves.toBeDefined();

      expect(prismaMock.cashTransaction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ drawerId: 'drawer-1' }),
      });
    });

    it('accepts a cash sale on a drawer that has been open for several days', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-22T17:00:00.000Z'), advanceTimers: true });
      setupDatabase({ drawers: [openDrawer({ openedAt: new Date('2026-12-18T15:00:00.000Z') })] });

      await expect(createSale(TENANT_ID, USER_ID, saleInput())).resolves.toBeDefined();
    });

    it('links the shift of a drawer opened on a previous UTC day', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-22T00:05:00.000Z'), advanceTimers: true });
      setupDatabase({
        drawers: [openDrawer({ openedAt: new Date('2026-12-21T15:00:00.000Z') })],
        shifts: [
          { id: 'shift-1', tenantId: TENANT_ID, drawerId: 'drawer-1', cashierId: 'staff-9', status: 'ACTIVE' },
        ],
      });

      await createSale(TENANT_ID, USER_ID, saleInput());

      expect(prismaMock.sale.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ staffId: 'staff-9' }),
      });
    });

    it('looks up the open drawer without a date window', async () => {
      setupDatabase();

      await createSale(TENANT_ID, USER_ID, saleInput());

      expect((prismaMock.cashDrawer.findFirst.mock.calls[0][0] as any).where).toEqual({
        tenantId: TENANT_ID,
        locationId: LOCATION_ID,
        status: 'OPEN',
      });
    });

    it('still rejects a cash sale when no drawer is open, before writing anything', async () => {
      setupDatabase({ drawers: [openDrawer({ status: 'CLOSED' })] });

      const attempt = createSale(TENANT_ID, USER_ID, saleInput());

      await expect(attempt).rejects.toBeInstanceOf(SaleValidationError);
      await expect(attempt).rejects.toMatchObject({
        code: 'NO_OPEN_DRAWER',
        message: expect.stringContaining('caja abierta'),
      });
      expect(prismaMock.sale.create).not.toHaveBeenCalled();
      expect(prismaMock.inventoryItem.updateMany).not.toHaveBeenCalled();
    });

    it('numbers the sale with the clinic date, not the UTC date', async () => {
      // 19:55 of Dec 21 in Mexico City.
      jest.useFakeTimers({ now: new Date('2026-12-22T01:55:07.123Z'), advanceTimers: true });
      setupDatabase();

      await createSale(TENANT_ID, USER_ID, saleInput());

      expect(prismaMock.sale.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ saleNumber: '20261221-195507123' }),
      });
    });
  });

  describe('stock validation (#313)', () => {
    it('rejects selling more units than there are in stock and writes nothing', async () => {
      const { stock } = setupDatabase({
        stock: [{ id: 'item-1', tenantId: TENANT_ID, name: 'Vacuna antirrábica', quantity: 3 }],
      });

      const attempt = createSale(
        TENANT_ID,
        USER_ID,
        saleInput({ items: [productLine({ quantity: 10, total: 1000 })], amountPaid: 1000 })
      );

      await expect(attempt).rejects.toBeInstanceOf(SaleValidationError);
      await expect(attempt).rejects.toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        message: 'Stock insuficiente para "Vacuna antirrábica": hay 3 disponibles y se intentan vender 10.',
      });
      expect(stock[0].quantity).toBe(3);
      expect(prismaMock.sale.create).not.toHaveBeenCalled();
      expect(prismaMock.inventoryItem.updateMany).not.toHaveBeenCalled();
      expect(prismaMock.inventoryItem.update).not.toHaveBeenCalled();
      expect(prismaMock.cashTransaction.create).not.toHaveBeenCalled();
    });

    it('adds up the lines of the same product before comparing with the stock', async () => {
      setupDatabase({
        stock: [{ id: 'item-1', tenantId: TENANT_ID, name: 'Vacuna antirrábica', quantity: 3 }],
      });

      const attempt = createSale(
        TENANT_ID,
        USER_ID,
        saleInput({ items: [productLine({ quantity: 2 }), productLine({ quantity: 2 })] })
      );

      await expect(attempt).rejects.toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        message: expect.stringContaining('hay 3 disponibles y se intentan vender 4'),
      });
      expect(prismaMock.sale.create).not.toHaveBeenCalled();
    });

    it('sells exactly the remaining stock and leaves it at zero', async () => {
      const { stock } = setupDatabase({
        stock: [{ id: 'item-1', tenantId: TENANT_ID, name: 'Vacuna antirrábica', quantity: 3 }],
      });

      await createSale(
        TENANT_ID,
        USER_ID,
        saleInput({ items: [productLine({ quantity: 3, total: 300 })], amountPaid: 300 })
      );

      expect(stock[0].quantity).toBe(0);
      expect(prismaMock.inventoryItem.updateMany).toHaveBeenCalledWith({
        where: { id: 'item-1', tenantId: TENANT_ID, quantity: { gte: 3 } },
        data: { quantity: { decrement: 3 } },
      });
      expect(prismaMock.inventoryMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ itemId: 'item-1', type: 'SALE_OUT', quantity: -3 }),
      });
    });

    it('rejects the sale when the stock runs out between the check and the discount', async () => {
      setupDatabase({
        stock: [{ id: 'item-1', tenantId: TENANT_ID, name: 'Vacuna antirrábica', quantity: 3 }],
      });
      // Another sale takes the units after this one validated them.
      prismaMock.inventoryItem.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        createSale(TENANT_ID, USER_ID, saleInput({ items: [productLine({ quantity: 3 })] }))
      ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
      expect(prismaMock.inventoryMovement.create).not.toHaveBeenCalled();
    });

    it('rejects a product that does not belong to the clinic', async () => {
      setupDatabase({
        stock: [{ id: 'item-1', tenantId: 'another-tenant', name: 'Ajeno', quantity: 50 }],
      });

      await expect(createSale(TENANT_ID, USER_ID, saleInput())).rejects.toMatchObject({
        code: 'PRODUCT_NOT_FOUND',
      });
      expect(prismaMock.sale.create).not.toHaveBeenCalled();
    });

    it.each([0, -2, Number.NaN])('rejects a line with quantity %p', async (quantity) => {
      setupDatabase();

      await expect(
        createSale(TENANT_ID, USER_ID, saleInput({ items: [productLine({ quantity })] }))
      ).rejects.toMatchObject({ code: 'INVALID_QUANTITY' });
      expect(prismaMock.sale.create).not.toHaveBeenCalled();
    });

    it('does not check stock for services', async () => {
      setupDatabase({ stock: [] });

      await expect(
        createSale(TENANT_ID, USER_ID, saleInput({ items: [serviceLine()], amountPaid: 300 }))
      ).resolves.toBeDefined();
      expect(prismaMock.inventoryItem.updateMany).not.toHaveBeenCalled();
    });
  });
});

describe('getSalesStats (#312)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('uses the clinic day and month instead of the UTC ones', async () => {
    // 19:00 of Dec 31 in Mexico City; in UTC it is already Jan 1.
    jest.useFakeTimers({ now: new Date('2027-01-01T01:00:00.000Z'), advanceTimers: true });
    prismaMock.tenant.findUnique.mockResolvedValue({
      countryCode: 'MX',
      tenantSettings: { timezone: 'UTC' },
    } as any);
    prismaMock.sale.aggregate.mockResolvedValue({ _sum: { total: null }, _count: 0 } as any);

    await getSalesStats(TENANT_ID);

    const [today, month] = prismaMock.sale.aggregate.mock.calls.map((call) => (call[0] as any).where.createdAt);
    expect(today).toEqual({
      gte: new Date('2026-12-31T06:00:00.000Z'),
      lt: new Date('2027-01-01T06:00:00.000Z'),
    });
    expect(month).toEqual({
      gte: new Date('2026-12-01T06:00:00.000Z'),
      lt: new Date('2027-01-01T06:00:00.000Z'),
    });
  });
});
