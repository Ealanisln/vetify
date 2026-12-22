/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';
import { POST as openDrawer } from '@/app/api/caja/open/route';
import { POST as closeDrawer } from '@/app/api/caja/close/route';

// Refs #317: invalid amounts answered 500 "Error interno del servidor", and the
// cashier chosen when opening was dropped without telling anyone.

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

const jsonRequest = (body: unknown): Request =>
  ({ json: () => Promise.resolve(body) }) as unknown as Request;

const brokenRequest = (): Request =>
  ({ json: () => Promise.reject(new SyntaxError('Unexpected token')) }) as unknown as Request;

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

describe('POST /api/caja/open: invalid amounts (#317)', () => {
  it.each([
    [{ initialAmount: -1 }, 'El monto inicial no puede ser negativo'],
    [{ initialAmount: 'mil' }, 'El monto inicial debe ser un número'],
    [{ initialAmount: '500' }, 'El monto inicial debe ser un número'],
    [{ initialAmount: null }, 'El monto inicial debe ser un número'],
    [{}, 'El monto inicial es requerido'],
    [{ initialAmount: 100000000 }, 'El monto inicial es demasiado grande'],
  ])('answers 400 to %p', async (fields, message) => {
    const response = await openDrawer(jsonRequest({ tenantId: TENANT_ID, ...fields }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: message, code: 'VALIDATION_ERROR' });
    expect(prismaMock.cashDrawer.create).not.toHaveBeenCalled();
  });

  it('answers 400 when the clinic is missing', async () => {
    const response = await openDrawer(jsonRequest({ initialAmount: 500 }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Falta la clínica de la caja',
      code: 'VALIDATION_ERROR',
    });
  });

  it('answers 400 when the body is not JSON', async () => {
    const response = await openDrawer(brokenRequest());

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'La solicitud no tiene un formato válido',
      code: 'VALIDATION_ERROR',
    });
  });

  it('still accepts an opening amount of zero', async () => {
    prismaMock.cashDrawer.findFirst.mockResolvedValue(null);
    prismaMock.cashDrawer.create.mockResolvedValue({ id: 'drawer-1', status: 'OPEN' } as any);

    const response = await openDrawer(jsonRequest({ tenantId: TENANT_ID, initialAmount: 0 }));

    expect(response.status).toBe(201);
  });

  it('keeps answering 500 to an unexpected error', async () => {
    prismaMock.cashDrawer.findFirst.mockRejectedValue(new Error('connection lost'));

    const response = await openDrawer(jsonRequest({ tenantId: TENANT_ID, initialAmount: 500 }));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Error interno del servidor' });
  });
});

describe('POST /api/caja/close: invalid amounts (#317)', () => {
  it.each([
    [{ finalAmount: -1 }, 'El efectivo contado no puede ser negativo'],
    [{ finalAmount: 'mil' }, 'El efectivo contado debe ser un número'],
    [{}, 'El efectivo contado es requerido'],
    [{ finalAmount: 100000000 }, 'El efectivo contado es demasiado grande'],
  ])('answers 400 to %p', async (fields, message) => {
    const response = await closeDrawer(
      jsonRequest({ tenantId: TENANT_ID, drawerId: 'drawer-1', ...fields })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: message, code: 'VALIDATION_ERROR' });
    expect(prismaMock.cashDrawer.update).not.toHaveBeenCalled();
  });

  it('answers 400 when the drawer is missing', async () => {
    const response = await closeDrawer(jsonRequest({ tenantId: TENANT_ID, finalAmount: 100 }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Indica la caja que se va a cerrar',
      code: 'VALIDATION_ERROR',
    });
  });

  it('answers 400 when the body is not JSON', async () => {
    const response = await closeDrawer(brokenRequest());

    expect(response.status).toBe(400);
  });
});

describe('POST /api/caja/open: responsible cashier (#317)', () => {
  beforeEach(() => {
    prismaMock.cashDrawer.findFirst.mockResolvedValue(null);
    prismaMock.cashDrawer.create.mockResolvedValue({ id: 'drawer-1', status: 'OPEN' } as any);
    prismaMock.staff.findFirst.mockResolvedValue({ id: 'staff-1', name: 'Luis' } as any);
  });

  const openWithCashier = () =>
    openDrawer(jsonRequest({ tenantId: TENANT_ID, initialAmount: 500, staffId: 'staff-1' }));

  it('says the cashier was not assigned when the plan has no shifts', async () => {
    (checkShiftManagementAccess as jest.Mock).mockResolvedValue(false);

    const response = await openWithCashier();
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.shift).toBeNull();
    expect(body.shiftNotice).toBe(
      'La caja se abrió, pero Luis no quedó como cajero responsable: tu plan no incluye turnos de caja. Las ventas se registrarán sin cajero.'
    );
    expect(prismaMock.cashShift.create).not.toHaveBeenCalled();
  });

  it('says the cashier was not assigned when they already have an active shift', async () => {
    (checkShiftManagementAccess as jest.Mock).mockResolvedValue(true);
    prismaMock.cashShift.findFirst.mockResolvedValue({ id: 'shift-9' } as any);

    const response = await openWithCashier();
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.shift).toBeNull();
    expect(body.shiftNotice).toBe(
      'La caja se abrió, pero Luis no quedó como cajero responsable: ya tiene un turno activo en otra caja. Termina ese turno e inicia uno en esta caja.'
    );
  });

  it('gives no notice when the shift of the cashier starts', async () => {
    (checkShiftManagementAccess as jest.Mock).mockResolvedValue(true);
    prismaMock.cashShift.findFirst.mockResolvedValue(null);
    prismaMock.cashShift.create.mockResolvedValue({ id: 'shift-1', cashierId: 'staff-1' } as any);

    const response = await openWithCashier();
    const body = await response.json();

    expect(body.shift).toEqual({ id: 'shift-1', cashierId: 'staff-1' });
    expect(body).not.toHaveProperty('shiftNotice');
  });

  it('gives no notice when no cashier was chosen', async () => {
    const response = await openDrawer(jsonRequest({ tenantId: TENANT_ID, initialAmount: 500 }));

    expect(await response.json()).not.toHaveProperty('shiftNotice');
  });
});
