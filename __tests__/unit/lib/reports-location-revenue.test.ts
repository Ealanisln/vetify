/**
 * @jest-environment node
 *
 * Issue #318: the location filter of the daily and monthly sales queries was
 * built with a nested `prisma.$queryRaw`, which hands the outer query a pending
 * query as a bound value instead of a piece of SQL.
 */

jest.mock('server-only', () => ({}), { virtual: true });

// jest.setup.cjs stubs @prisma/client; this file needs the real `Prisma.sql`.
jest.mock('@prisma/client', () => jest.requireActual('@prisma/client'));

jest.mock('@/lib/prisma', () => ({
  prisma: {
    sale: { aggregate: jest.fn() },
    $queryRaw: jest.fn(),
  },
}));

jest.mock('@/lib/locations', () => ({
  getStaffLocationIds: jest.fn(),
}));

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getLocationRevenueAnalytics } from '@/lib/reports-location';

const queryRaw = prisma.$queryRaw as unknown as jest.Mock;
const saleAggregate = prisma.sale.aggregate as jest.Mock;

/** The SQL text and bound values the tagged template would send to Postgres. */
function sentQueries() {
  return queryRaw.mock.calls.map(([strings, ...values]) =>
    Prisma.sql(strings as TemplateStringsArray, ...values)
  );
}

describe('getLocationRevenueAnalytics raw queries (#318)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    saleAggregate.mockResolvedValue({ _sum: { total: 0 }, _count: { id: 0 } });
    queryRaw.mockResolvedValue([]);
  });

  it('filters the daily and monthly sales by location with plain SQL', async () => {
    await getLocationRevenueAnalytics('tenant-1', 'location-1');

    const queries = sentQueries();
    expect(queries).toHaveLength(2);
    for (const query of queries) {
      expect(query.text).toContain('"locationId" = $');
      expect(query.values).toContain('location-1');
      // Every bound value is a scalar Postgres can take.
      for (const value of query.values) {
        expect(typeof value === 'string' || value instanceof Date).toBe(true);
      }
    }
  });

  it('runs exactly one query per series, without nested queries', async () => {
    await getLocationRevenueAnalytics('tenant-1', 'location-1');

    expect(queryRaw).toHaveBeenCalledTimes(2);
  });

  it('adds no location filter for the whole clinic', async () => {
    await getLocationRevenueAnalytics('tenant-1', null);

    for (const query of sentQueries()) {
      expect(query.text).not.toContain('"locationId"');
      expect(query.values).toHaveLength(2);
    }
  });
});
