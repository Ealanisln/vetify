/**
 * @jest-environment node
 *
 * Cash reports are asked for by clinic calendar days. The server runs in
 * UTC, so both the custom range and the presets (today, week, month) have to
 * be turned into instants with the clinic timezone: with the server's day, a
 * clinic in Mexico gets the wrong days summed after 18:00.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest } from 'next/server';
import { prismaMock } from '../../mocks/prisma';
import { GET } from '@/app/api/caja/reports/route';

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

// Tuesday Dec 22, 19:00 in Mexico City: already Dec 23 in UTC.
const TUESDAY_EVENING = new Date('2026-12-23T01:00:00.000Z');
// Dec 31, 19:00 in Mexico City: already January in UTC.
const NEW_YEARS_EVE_EVENING = new Date('2027-01-01T01:00:00.000Z');

const getReport = (query: string) =>
  GET(new NextRequest(`http://localhost:3000/api/caja/reports${query}`));

const transactionRange = () =>
  (prismaMock.cashTransaction.findMany.mock.calls[0][0] as any).where.createdAt;

const shiftRange = () =>
  (prismaMock.cashShift.findMany.mock.calls[0][0] as any).where.startedAt;

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(TUESDAY_EVENING);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  (findUserById as jest.Mock).mockResolvedValue({ id: 'user-1', tenantId: TENANT_ID });
  (checkShiftManagementAccess as jest.Mock).mockResolvedValue(true);
  prismaMock.tenant.findUnique.mockResolvedValue({
    countryCode: 'MX',
    tenantSettings: { timezone: 'UTC' },
  } as any);
  prismaMock.cashTransaction.findMany.mockResolvedValue([]);
  prismaMock.cashShift.findMany.mockResolvedValue([]);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('GET /api/caja/reports, custom period', () => {
  it('queries the clinic calendar days, not the UTC days', async () => {
    const response = await getReport('?period=custom&startDate=2026-12-20&endDate=2026-12-22');

    expect(response.status).toBe(200);
    // Dec 20-22 in Mexico City (UTC-6): from 06:00Z of the 20th to 05:59:59.999Z of the 23rd.
    const expected = {
      gte: new Date('2026-12-20T06:00:00.000Z'),
      lte: new Date('2026-12-23T05:59:59.999Z'),
    };
    expect(transactionRange()).toEqual(expected);
    expect(shiftRange()).toEqual(expected);
  });

  it('includes a sale made at 19:00 Mexico time on the last day', async () => {
    await getReport('?period=custom&startDate=2026-12-20&endDate=2026-12-22');

    const sevenPmLastDay = new Date('2026-12-23T01:00:00.000Z');
    const { gte, lte } = transactionRange();
    expect(sevenPmLastDay >= gte && sevenPmLastDay <= lte).toBe(true);
  });

  it('leaves out a sale made the evening before the first day', async () => {
    await getReport('?period=custom&startDate=2026-12-20&endDate=2026-12-22');

    // Dec 19, 19:00 in Mexico City: already Dec 20 in UTC.
    const previousEvening = new Date('2026-12-20T01:00:00.000Z');
    expect(previousEvening >= transactionRange().gte).toBe(false);
  });

  it('uses the timezone the clinic configured', async () => {
    prismaMock.tenant.findUnique.mockResolvedValue({
      countryCode: 'MX',
      tenantSettings: { timezone: 'America/Tijuana' },
    } as any);

    await getReport('?period=custom&startDate=2026-12-20&endDate=2026-12-22');

    expect(transactionRange()).toEqual({
      gte: new Date('2026-12-20T08:00:00.000Z'),
      lte: new Date('2026-12-23T07:59:59.999Z'),
    });
  });

  it('returns the clinic days of the period along with the instants', async () => {
    const response = await getReport('?period=custom&startDate=2026-12-20&endDate=2026-12-22');
    const body = await response.json();

    expect(body.period).toEqual({
      start: '2026-12-20T06:00:00.000Z',
      end: '2026-12-23T05:59:59.999Z',
      startDate: '2026-12-20',
      endDate: '2026-12-22',
    });
  });

  it('rejects a date it cannot read instead of failing', async () => {
    const response = await getReport('?period=custom&startDate=no-es-fecha&endDate=2026-12-22');

    expect(response.status).toBe(400);
    expect(prismaMock.cashTransaction.findMany).not.toHaveBeenCalled();
  });

  it('still asks for both dates', async () => {
    const response = await getReport('?period=custom&startDate=2026-12-20');

    expect(response.status).toBe(400);
  });
});

describe('GET /api/caja/reports, preset periods after 18:00 Mexico time', () => {
  it('"day" is the clinic\'s today, not the server\'s', async () => {
    await getReport('?period=day');

    expect(transactionRange()).toEqual({
      gte: new Date('2026-12-22T06:00:00.000Z'),
      lte: new Date('2026-12-23T05:59:59.999Z'),
    });
  });

  it('defaults to the clinic\'s today when no period is sent', async () => {
    await getReport('');

    expect(shiftRange()).toEqual({
      gte: new Date('2026-12-22T06:00:00.000Z'),
      lte: new Date('2026-12-23T05:59:59.999Z'),
    });
  });

  it('"week" runs Monday to Sunday of the clinic week', async () => {
    await getReport('?period=week');

    // Monday Dec 21 to Sunday Dec 27, 2026.
    expect(transactionRange()).toEqual({
      gte: new Date('2026-12-21T06:00:00.000Z'),
      lte: new Date('2026-12-28T05:59:59.999Z'),
    });
  });

  it('"week" on a Sunday evening still belongs to the week that is ending', async () => {
    // Sunday Dec 27, 19:00 in Mexico City: already Monday Dec 28 in UTC.
    jest.setSystemTime(new Date('2026-12-28T01:00:00.000Z'));

    await getReport('?period=week');

    expect(transactionRange()).toEqual({
      gte: new Date('2026-12-21T06:00:00.000Z'),
      lte: new Date('2026-12-28T05:59:59.999Z'),
    });
  });

  it('"month" is the clinic\'s month on the last evening of the month', async () => {
    jest.setSystemTime(NEW_YEARS_EVE_EVENING);

    await getReport('?period=month');

    expect(transactionRange()).toEqual({
      gte: new Date('2026-12-01T06:00:00.000Z'),
      lte: new Date('2027-01-01T05:59:59.999Z'),
    });
  });

  it('"lastMonth" is the month before the clinic\'s month', async () => {
    jest.setSystemTime(NEW_YEARS_EVE_EVENING);

    await getReport('?period=lastMonth');

    expect(transactionRange()).toEqual({
      gte: new Date('2026-11-01T06:00:00.000Z'),
      lte: new Date('2026-12-01T05:59:59.999Z'),
    });
  });

  it('"lastMonth" in January goes back to December of the year before', async () => {
    jest.setSystemTime(new Date('2027-01-15T18:00:00.000Z'));

    await getReport('?period=lastMonth');

    expect(transactionRange()).toEqual({
      gte: new Date('2026-12-01T06:00:00.000Z'),
      lte: new Date('2027-01-01T05:59:59.999Z'),
    });
  });
});

describe('GET /api/caja/reports?groupBy=day', () => {
  it('puts an evening sale in its clinic day', async () => {
    prismaMock.cashTransaction.findMany.mockResolvedValue([
      {
        id: 'tx-1',
        type: 'SALE_CASH',
        amount: 250,
        // Dec 22, 19:00 in Mexico City.
        createdAt: new Date('2026-12-23T01:00:00.000Z'),
        cashDrawer: { id: 'drawer-1', locationId: null, openedAt: new Date() },
        shift: null,
      },
    ] as any);

    const response = await getReport('?period=day&groupBy=day');
    const body = await response.json();

    expect(body.byDay).toEqual([
      { date: '2026-12-22', income: 250, expenses: 0, net: 250, transactionCount: 1 },
    ]);
  });
});
