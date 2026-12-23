/**
 * @jest-environment node
 *
 * The shift report breaks the shift down by hour of the day. The server runs
 * in UTC, so getHours() gives the UTC hour: an evening shift in Mexico
 * (17:00-20:00) reads as 23:00-02:00 and loses its whole breakdown.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest } from 'next/server';
import { prismaMock } from '../../mocks/prisma';
import { GET } from '@/app/api/caja/reports/shift/[shiftId]/route';

jest.mock('@kinde-oss/kinde-auth-nextjs/server', () => ({
  getKindeServerSession: () => ({ getUser: async () => ({ id: 'user-1' }) }),
}));

jest.mock('@/lib/db/queries/users', () => ({
  findUserById: jest.fn(),
}));

jest.mock('@/lib/plan-limits', () => ({
  checkShiftManagementAccess: jest.fn(),
}));

import { findUserById } from '@/lib/db/queries/users';
import { checkShiftManagementAccess } from '@/lib/plan-limits';

const TENANT_ID = 'tenant-1';

const getShiftReport = () =>
  GET(new NextRequest('http://localhost:3000/api/caja/reports/shift/shift-1'), {
    params: Promise.resolve({ shiftId: 'shift-1' }),
  });

const eveningShift = {
  id: 'shift-1',
  status: 'ENDED',
  // 17:00 to 20:00 in Mexico City on Dec 22.
  startedAt: new Date('2026-12-22T23:00:00.000Z'),
  endedAt: new Date('2026-12-23T02:00:00.000Z'),
  startingBalance: 500,
  endingBalance: 750,
  notes: null,
  handoffNotes: null,
  handedOffAt: null,
  cashier: { id: 'staff-1', name: 'Ana', position: 'RECEPTIONIST', email: null },
  drawer: { id: 'drawer-1', status: 'OPEN', locationId: null },
  handedOffTo: null,
  transactions: [
    {
      id: 'tx-1',
      type: 'SALE_CASH',
      amount: 250,
      description: null,
      // 19:30 in Mexico City.
      createdAt: new Date('2026-12-23T01:30:00.000Z'),
      relatedId: null,
      relatedType: null,
      SalePayment: null,
    },
  ],
};

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  (findUserById as jest.Mock).mockResolvedValue({ id: 'user-1', tenantId: TENANT_ID });
  (checkShiftManagementAccess as jest.Mock).mockResolvedValue(true);
  prismaMock.tenant.findUnique.mockResolvedValue({
    countryCode: 'MX',
    tenantSettings: { timezone: 'UTC' },
  } as any);
  prismaMock.cashShift.findFirst.mockResolvedValue(eveningShift as any);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('GET /api/caja/reports/shift/[shiftId], hourly breakdown', () => {
  it('lists the hours of the shift on the clinic clock', async () => {
    const response = await getShiftReport();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.hourlyBreakdown.map((h: any) => h.hour)).toEqual([17, 18, 19, 20]);
  });

  it('puts a 19:30 sale in the 19:00 bucket', async () => {
    const body = await (await getShiftReport()).json();

    expect(body.hourlyBreakdown.find((h: any) => h.hour === 19)).toEqual({
      hour: 19,
      count: 1,
      income: 250,
      expenses: 0,
      net: 250,
    });
  });

  it('uses the timezone the clinic configured', async () => {
    prismaMock.tenant.findUnique.mockResolvedValue({
      countryCode: 'MX',
      tenantSettings: { timezone: 'America/Tijuana' },
    } as any);

    const body = await (await getShiftReport()).json();

    // The same instants are 15:00 to 18:00 in Tijuana.
    expect(body.hourlyBreakdown.map((h: any) => h.hour)).toEqual([15, 16, 17, 18]);
    expect(body.hourlyBreakdown.find((h: any) => h.hour === 17).count).toBe(1);
  });
});
