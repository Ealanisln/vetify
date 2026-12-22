import { POST } from '@/app/api/sales/route';

jest.mock('@kinde-oss/kinde-auth-nextjs/server', () => ({
  getKindeServerSession: () => ({ getUser: async () => ({ id: 'user-1' }) }),
}));

jest.mock('@/lib/db/queries/users', () => ({
  findUserById: jest.fn(),
}));

jest.mock('@/lib/sales', () => ({
  ...jest.requireActual('@/lib/sales'),
  createSale: jest.fn(),
}));

import { findUserById } from '@/lib/db/queries/users';
import { createSale, SaleValidationError } from '@/lib/sales';

const saleRequest = (): Request =>
  ({
    json: () =>
      Promise.resolve({
        items: [{ type: 'product', itemId: 'item-1', description: 'Vacuna', quantity: 10, unitPrice: 100, total: 1000 }],
        paymentMethod: 'CASH',
        amountPaid: 1000,
      }),
  }) as unknown as Request;

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  (findUserById as jest.Mock).mockResolvedValue({ id: 'user-1', tenant: { id: 'tenant-1' } });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('POST /api/sales', () => {
  it('answers 400 with the stock message when the sale oversells (#313)', async () => {
    const message = 'Stock insuficiente para "Vacuna": hay 3 disponibles y se intentan vender 10.';
    (createSale as jest.Mock).mockRejectedValue(new SaleValidationError('INSUFFICIENT_STOCK', message));

    const response = await POST(saleRequest());

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: message, code: 'INSUFFICIENT_STOCK' });
  });

  it('answers 400 with the drawer message when no drawer is open (#312)', async () => {
    const message =
      'No se puede procesar una venta en efectivo sin tener la caja abierta. Por favor, abra la caja primero.';
    (createSale as jest.Mock).mockRejectedValue(new SaleValidationError('NO_OPEN_DRAWER', message));

    const response = await POST(saleRequest());

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: message, code: 'NO_OPEN_DRAWER' });
  });

  it('keeps answering 500 without details on unexpected errors', async () => {
    (createSale as jest.Mock).mockRejectedValue(new Error('connection reset'));

    const response = await POST(saleRequest());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Error interno del servidor' });
  });

  it('answers 201 with the sale', async () => {
    (createSale as jest.Mock).mockResolvedValue({ id: 'sale-1', saleNumber: '20261221-180500000' });

    const response = await POST(saleRequest());

    expect(response.status).toBe(201);
    expect(createSale).toHaveBeenCalledWith('tenant-1', 'user-1', expect.objectContaining({ paymentMethod: 'CASH' }));
  });
});
