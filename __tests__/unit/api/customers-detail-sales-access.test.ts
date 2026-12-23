/**
 * @jest-environment node
 */

// GET /api/customers/:id through the real route handler and getCustomerById,
// with prisma and the session mocked. The customer file shows the purchases
// only to roles with sales:read, and the server must not send them otherwise
// (position OTHER has customers:read and no sales permission).

import { prismaMock } from '../../mocks/prisma';

jest.mock('@/lib/auth', () => ({
  requireAuth: jest.fn(),
  requirePermission: jest.fn(),
}));

import { NextRequest } from 'next/server';
import { GET } from '@/app/api/customers/[id]/route';
import { requireAuth, requirePermission } from '@/lib/auth';

const session = { tenant: { id: 'tenant-1' }, user: { id: 'u1' } };
const params = { params: Promise.resolve({ id: 'customer-1' }) };
const getRequest = () => new NextRequest('http://localhost/api/customers/customer-1');

const SALES_INCLUDE = {
  select: { id: true, saleNumber: true, total: true, createdAt: true, status: true },
  orderBy: { createdAt: 'desc' },
  take: 5,
};

function findFirstArgs() {
  return prismaMock.customer.findFirst.mock.calls[0][0] as {
    where: Record<string, unknown>;
    include: Record<string, unknown>;
  };
}

describe('GET /api/customers/:id: purchases', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (requireAuth as jest.Mock).mockResolvedValue(session);
    (requirePermission as jest.Mock).mockResolvedValue(session);
    prismaMock.customer.findFirst.mockImplementation((async ({ include }: { include: Record<string, unknown> }) => ({
      id: 'customer-1',
      name: 'Carla',
      pets: [],
      appointments: [],
      ...(include.sales ? { sales: [{ id: 'sale-1', saleNumber: 'V-1', total: 1190, status: 'COMPLETED' }] } : {}),
    })) as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends the purchases to a role that can read sales', async () => {
    const res = await GET(getRequest(), params);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(requirePermission).toHaveBeenCalledWith('sales', 'read');
    expect(body.sales).toHaveLength(1);
    expect(findFirstArgs().where).toEqual({ id: 'customer-1', tenantId: 'tenant-1' });
  });

  it('loads the five most recent purchases with only the fields the file shows', async () => {
    await GET(getRequest(), params);

    expect(findFirstArgs().include.sales).toEqual(SALES_INCLUDE);
  });

  it('does not load nor send the purchases to a role without sales access', async () => {
    (requirePermission as jest.Mock).mockRejectedValue(
      new Error("Access denied. You don't have permission to read sales.")
    );

    const res = await GET(getRequest(), params);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.name).toBe('Carla');
    expect(body).not.toHaveProperty('sales');
    expect(findFirstArgs().include).not.toHaveProperty('sales');
    // Still scoped to the clinic of the session
    expect(requireAuth).toHaveBeenCalled();
    expect(findFirstArgs().where).toEqual({ id: 'customer-1', tenantId: 'tenant-1' });
  });

  it('keeps refusing a user whose access to the clinic is disabled', async () => {
    const denied = Object.assign(new Error('Access denied. Staff access to this clinic is disabled'), {
      code: 'STAFF_ACCESS_DENIED',
    });
    (requirePermission as jest.Mock).mockRejectedValue(denied);

    const res = await GET(getRequest(), params);

    expect(res.status).toBe(403);
    expect(prismaMock.customer.findFirst).not.toHaveBeenCalled();
  });

  it('does not treat an unexpected error as a missing permission', async () => {
    (requirePermission as jest.Mock).mockRejectedValue(new Error('connection lost'));

    const res = await GET(getRequest(), params);

    expect(res.status).toBe(500);
    expect(prismaMock.customer.findFirst).not.toHaveBeenCalled();
  });

  it('answers 404 for a customer of another clinic', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(null);

    const res = await GET(getRequest(), params);

    expect(res.status).toBe(404);
  });
});
