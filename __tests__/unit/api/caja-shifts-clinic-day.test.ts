/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * @jest-environment node
 *
 * The shift history is asked for by clinic calendar day. The server runs in
 * UTC, so the day has to be turned into instants with the clinic timezone:
 * with the UTC day, a shift started after 18:00 Mexico time is left out of
 * its own day and shows up in the next one.
 */
import { NextRequest } from 'next/server';
import { prismaMock } from '../../mocks/prisma';
import { GET } from '@/app/api/caja/shifts/route';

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

const listShifts = (query: string) =>
  GET(new NextRequest(`http://localhost:3000/api/caja/shifts${query}`));

const startedAtFilter = () =>
  (prismaMock.cashShift.findMany.mock.calls[0][0] as any).where.startedAt;

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  (findUserById as jest.Mock).mockResolvedValue({ id: 'user-1', tenantId: TENANT_ID });
  (checkShiftManagementAccess as jest.Mock).mockResolvedValue(true);
  prismaMock.tenant.findUnique.mockResolvedValue({
    countryCode: 'MX',
    tenantSettings: { timezone: 'UTC' },
  } as any);
  prismaMock.cashShift.findMany.mockResolvedValue([]);
  prismaMock.cashShift.count.mockResolvedValue(0);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('GET /api/caja/shifts?date=', () => {
  it('filters by the clinic calendar day, not by the UTC day', async () => {
    const response = await listShifts('?date=2026-12-22');

    expect(response.status).toBe(200);
    // Dec 22 in Mexico City (UTC-6) runs from 06:00Z to 05:59:59.999Z of Dec 23.
    expect(startedAtFilter()).toEqual({
      gte: new Date('2026-12-22T06:00:00.000Z'),
      lte: new Date('2026-12-23T05:59:59.999Z'),
    });
  });

  it('includes a shift started at 19:00 Mexico time in that same day', async () => {
    await listShifts('?date=2026-12-22');

    const sevenPmClinic = new Date('2026-12-23T01:00:00.000Z');
    const { gte, lte } = startedAtFilter();
    expect(sevenPmClinic >= gte && sevenPmClinic <= lte).toBe(true);
  });

  it('leaves out a shift started the evening before', async () => {
    await listShifts('?date=2026-12-22');

    // Dec 21, 19:00 in Mexico City: already Dec 22 in UTC.
    const previousEvening = new Date('2026-12-22T01:00:00.000Z');
    expect(previousEvening >= startedAtFilter().gte).toBe(false);
  });

  it('uses the timezone the clinic configured', async () => {
    prismaMock.tenant.findUnique.mockResolvedValue({
      countryCode: 'MX',
      tenantSettings: { timezone: 'America/Tijuana' },
    } as any);

    await listShifts('?date=2026-12-22');

    expect(startedAtFilter()).toEqual({
      gte: new Date('2026-12-22T08:00:00.000Z'),
      lte: new Date('2026-12-23T07:59:59.999Z'),
    });
  });

  it('rejects a date it cannot read instead of failing', async () => {
    const response = await listShifts('?date=no-es-fecha');

    expect(response.status).toBe(400);
    expect(prismaMock.cashShift.findMany).not.toHaveBeenCalled();
  });

  it('does not filter by day when no date is sent', async () => {
    await listShifts('?status=ACTIVE');

    expect(startedAtFilter()).toBeUndefined();
  });
});
