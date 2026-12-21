/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Performance-related behavior, asserted on what the code does instead of on
 * wall-clock time: query arguments, number of queries, pagination bounds and
 * concurrency. A time threshold fails on a busy machine without any bug and
 * passes on a fast one even when the query shape regresses.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { prismaMock } from '../../mocks/prisma';
import { createTestTenant, createTestAppointment } from '../../utils/test-utils';

jest.mock('@/lib/auth', () => ({
  requireAuth: jest.fn(),
  requirePermission: jest.fn(),
}));

jest.mock('@/lib/email/email-service', () => ({
  sendAppointmentConfirmation: jest.fn(),
  sendAppointmentStaffNotification: jest.fn(),
}));

// `@sentry/nextjs` is mocked by test-utils; the scope it hands out is set in beforeEach.

jest.mock('@upstash/ratelimit', () => {
  const MockRatelimit: any = jest.fn().mockImplementation(() => ({ limit: jest.fn(), redis: {} }));
  MockRatelimit.slidingWindow = jest.fn().mockReturnValue({});
  return { Ratelimit: MockRatelimit };
});

jest.mock('@upstash/redis', () => ({
  Redis: jest.fn().mockImplementation(() => ({})),
}));

// Skip API-key authentication only; where-clause and pagination helpers stay real.
jest.mock('@/lib/api/api-key-auth', () => ({
  ...jest.requireActual('@/lib/api/api-key-auth'),
  withApiAuth: (handler: (request: unknown, context: unknown) => unknown) => (request: unknown) =>
    handler(request, { apiKey: { id: 'key-1', tenantId: 'tenant-1', locationId: null }, locationId: null }),
}));

import * as Sentry from '@sentry/nextjs';
import { NextRequest } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { GET as listAppointments } from '@/app/api/appointments/route';
import { GET as healthCheck } from '@/app/api/health/route';
import { GET as listCustomers } from '@/app/api/v1/customers/route';
import { PAGINATION_DEFAULTS } from '@/lib/pagination';
import { logDatabasePerformance, logPerformanceMetrics } from '@/lib/monitoring/sentry-integration';

const mockRequireAuth = requireAuth as jest.Mock;
const mockScope = {
  setTag: jest.fn(),
  setLevel: jest.fn(),
  setContext: jest.fn(),
  setExtra: jest.fn(),
};

function appointmentsRequest(params: Record<string, string> = {}): Request {
  const url = new URL('http://localhost:3000/api/appointments');
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  return new Request(url.toString());
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Lets every already-scheduled promise callback run. */
const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Arguments of the only `appointment.findMany` call. */
function onlyFindManyArgs(): any {
  expect(prismaMock.appointment.findMany).toHaveBeenCalledTimes(1);
  return prismaMock.appointment.findMany.mock.calls[0][0];
}

describe('Performance Tests', () => {
  let mockTenant: ReturnType<typeof createTestTenant>;
  let mockAppointment: ReturnType<typeof createTestAppointment>;

  beforeEach(() => {
    jest.clearAllMocks();

    mockTenant = createTestTenant();
    mockAppointment = createTestAppointment();

    (Sentry.withScope as jest.Mock).mockImplementation((callback: (scope: typeof mockScope) => void) =>
      callback(mockScope)
    );
    mockRequireAuth.mockResolvedValue({ user: { id: 'user-1' }, tenant: mockTenant });
    prismaMock.appointment.count.mockResolvedValue(1);
    prismaMock.appointment.findMany.mockResolvedValue([mockAppointment] as any);
  });

  describe('Database Query Performance', () => {
    it('should optimize appointment queries with proper indexing', async () => {
      const response = await listAppointments(
        appointmentsRequest({
          start_date: '2024-01-01',
          end_date: '2024-01-31',
          status: 'SCHEDULED',
        })
      );

      expect(response.status).toBe(200);

      const args = onlyFindManyArgs();
      // Tenant-scoped, filtered in the database and sorted by the indexed column.
      expect(args.where).toEqual({
        tenantId: mockTenant.id,
        dateTime: { gte: new Date('2024-01-01'), lte: new Date('2024-01-31') },
        status: 'SCHEDULED',
      });
      expect(args.orderBy).toEqual([{ dateTime: 'asc' }]);
      // Relations come back trimmed to the columns the list needs.
      expect(args.include).toEqual({
        customer: { select: { id: true, name: true, email: true, phone: true } },
        pet: { select: { id: true, name: true, species: true, breed: true } },
        staff: { select: { id: true, name: true, position: true } },
        location: { select: { id: true, name: true, slug: true } },
      });
      // The count runs on the same filter, so totals match the page.
      expect(prismaMock.appointment.count).toHaveBeenCalledWith({ where: args.where });
    });

    it('should use pagination for large result sets', async () => {
      const largeAppointmentList = Array.from({ length: 1000 }, (_, i) =>
        createTestAppointment({ id: `appointment-${i}` })
      );
      prismaMock.appointment.count.mockResolvedValue(largeAppointmentList.length);
      prismaMock.appointment.findMany.mockImplementation((async ({ skip, take }: any) =>
        largeAppointmentList.slice(skip, skip + take)) as any);

      const response = await listAppointments(appointmentsRequest({ page: '3', limit: '50' }));
      const body = await response.json();

      const args = onlyFindManyArgs();
      expect(args.skip).toBe(100);
      expect(args.take).toBe(50);
      expect(body.data).toHaveLength(50);
      expect(body.data[0].id).toBe('appointment-100');
      expect(body.data[49].id).toBe('appointment-149');
      expect(body.pagination).toEqual({
        page: 3,
        limit: 50,
        total: 1000,
        totalPages: 20,
        hasMore: true,
      });
    });

    it('should avoid N+1 queries with proper includes', async () => {
      const appointments = ['a', 'b', 'c'].map((suffix) => ({
        ...createTestAppointment({ id: `appointment-${suffix}` }),
        pet: { id: `pet-${suffix}`, name: 'Buddy', species: 'DOG' },
        customer: { id: `customer-${suffix}`, name: 'John Doe', email: 'john@example.com' },
        staff: { id: `staff-${suffix}`, name: 'Dr. Smith' },
      }));
      prismaMock.appointment.count.mockResolvedValue(appointments.length);
      prismaMock.appointment.findMany.mockResolvedValue(appointments as any);

      const response = await listAppointments(appointmentsRequest());
      const body = await response.json();

      // One list query (plus one count) no matter how many rows come back...
      const args = onlyFindManyArgs();
      expect(prismaMock.appointment.count).toHaveBeenCalledTimes(1);
      expect(Object.keys(args.include).sort()).toEqual(['customer', 'location', 'pet', 'staff']);

      // ...and no follow-up query per row for its relations.
      for (const model of [prismaMock.pet, prismaMock.customer, prismaMock.staff, prismaMock.location]) {
        expect(model.findMany).not.toHaveBeenCalled();
        expect(model.findUnique).not.toHaveBeenCalled();
        expect(model.findFirst).not.toHaveBeenCalled();
      }

      expect(body.data).toHaveLength(3);
      expect(body.data.map((a: any) => a.pet.id)).toEqual(['pet-a', 'pet-b', 'pet-c']);
      expect(body.data.map((a: any) => a.customer.id)).toEqual([
        'customer-a',
        'customer-b',
        'customer-c',
      ]);
      expect(body.data.map((a: any) => a.staff.id)).toEqual(['staff-a', 'staff-b', 'staff-c']);
    });
  });

  describe('API Response Time Performance', () => {
    it('should respond to health check with one database probe and no other I/O', async () => {
      const originalRedisUrl = process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_URL;
      // The route reports "degraded" above ~486 MB of heap; pin it so the
      // result does not depend on how loaded the Jest worker is.
      const memorySpy = jest
        .spyOn(process, 'memoryUsage')
        .mockReturnValue({ heapUsed: 100 * 1024 * 1024 } as NodeJS.MemoryUsage);
      prismaMock.$queryRaw.mockResolvedValue([{ '?column?': 1 }] as any);

      try {
        const response = await healthCheck();
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body.status).toBe('healthy');
        expect(body.checks.database.status).toBe('healthy');
        expect(body.checks.redis.status).toBe('not_configured');
        expect(body.checks.memory).toEqual({ status: 'healthy', usage: 100 });

        // Cheap by construction: a single `SELECT 1` and no network call.
        expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
        expect(global.fetch).not.toHaveBeenCalled();
        expect(prismaMock.appointment.findMany).not.toHaveBeenCalled();
        expect(prismaMock.appointment.count).not.toHaveBeenCalled();
      } finally {
        memorySpy.mockRestore();
        if (originalRedisUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = originalRedisUrl;
      }
    });

    it('should handle concurrent requests efficiently', async () => {
      const concurrentRequests = 10;
      const pendingCounts: Array<ReturnType<typeof deferred<number>>> = [];
      const pendingLists: Array<ReturnType<typeof deferred<unknown[]>>> = [];

      prismaMock.appointment.count.mockImplementation((() => {
        const pending = deferred<number>();
        pendingCounts.push(pending);
        return pending.promise;
      }) as any);
      prismaMock.appointment.findMany.mockImplementation((() => {
        const pending = deferred<unknown[]>();
        pendingLists.push(pending);
        return pending.promise;
      }) as any);

      const responses = Array.from({ length: concurrentRequests }, () =>
        listAppointments(appointmentsRequest({ limit: '10' }))
      );
      await flushPromises();

      // No query has resolved yet, and every request already started both of
      // its queries: nothing waits for the count or for another request.
      expect(pendingCounts).toHaveLength(concurrentRequests);
      expect(pendingLists).toHaveLength(concurrentRequests);

      pendingCounts.forEach((pending) => pending.resolve(1));
      pendingLists.forEach((pending) => pending.resolve([mockAppointment]));

      const results = await Promise.all(responses);
      expect(results.map((r) => r.status)).toEqual(Array(concurrentRequests).fill(200));
      expect(prismaMock.appointment.findMany).toHaveBeenCalledTimes(concurrentRequests);
      expect(prismaMock.appointment.count).toHaveBeenCalledTimes(concurrentRequests);
    });
  });

  describe('Memory Usage Performance', () => {
    it('should handle large datasets without loading unbounded rows', async () => {
      prismaMock.appointment.count.mockResolvedValue(10000);
      prismaMock.appointment.findMany.mockResolvedValue([]);

      const takeFor = async (params: Record<string, string>) => {
        prismaMock.appointment.findMany.mockClear();
        const response = await listAppointments(appointmentsRequest(params));
        expect(response.status).toBe(200);
        return onlyFindManyArgs().take;
      };

      // A client cannot ask for more than the page cap...
      expect(await takeFor({ limit: '100000' })).toBe(PAGINATION_DEFAULTS.MAX_LIMIT);
      // ...a list without parameters gets the default page...
      expect(await takeFor({})).toBe(PAGINATION_DEFAULTS.DEFAULT_LIMIT);
      // ...a calendar range gets every row up to a fixed cap...
      expect(await takeFor({ start_date: '2024-01-01', end_date: '2024-03-31' })).toBe(2000);
      // ...and a range too long to be a calendar view is paginated again.
      expect(await takeFor({ start_date: '2024-01-01', end_date: '2024-12-31' })).toBe(
        PAGINATION_DEFAULTS.DEFAULT_LIMIT
      );
    });
  });

  describe('Database Connection Performance', () => {
    it('should maintain connection pool efficiently', async () => {
      const operations = 50;

      const responses = await Promise.all(
        Array.from({ length: operations }, (_, i) =>
          listAppointments(appointmentsRequest({ page: String(i + 1), limit: '10' }))
        )
      );

      expect(responses.map((r) => r.status)).toEqual(Array(operations).fill(200));
      // Two queries per request, whatever the page: 50 requests hold 100
      // queries, not a number that grows with the rows returned.
      expect(prismaMock.appointment.findMany).toHaveBeenCalledTimes(operations);
      expect(prismaMock.appointment.count).toHaveBeenCalledTimes(operations);
      expect(prismaMock.appointment.findMany.mock.calls.map(([args]: any) => args.skip)).toEqual(
        Array.from({ length: operations }, (_, i) => i * 10)
      );
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('should handle connection failures gracefully', async () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
      prismaMock.appointment.findMany.mockRejectedValueOnce(new Error('Connection failed'));

      try {
        const response = await listAppointments(appointmentsRequest());

        // The failure becomes a 500 with a generic message, not a rejection
        // and not the driver error.
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({
          success: false,
          error: 'Error interno del servidor',
        });
      } finally {
        consoleError.mockRestore();
      }
    });
  });

  describe('Search Performance', () => {
    it('should perform text search efficiently', async () => {
      const searchTerm = 'checkup';
      prismaMock.customer.findMany.mockResolvedValue([]);
      prismaMock.customer.count.mockResolvedValue(0);

      const response = await listCustomers(
        new NextRequest(`http://localhost:3000/api/v1/customers?search=${searchTerm}&limit=20`)
      );

      expect(response.status).toBe(200);
      // The filter runs in the database, scoped to the tenant and bounded:
      // one query, not a full read filtered in memory.
      expect(prismaMock.customer.findMany).toHaveBeenCalledTimes(1);
      expect(prismaMock.customer.findMany).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-1',
          OR: [
            { name: { contains: searchTerm, mode: 'insensitive' } },
            { email: { contains: searchTerm, mode: 'insensitive' } },
            { phone: { contains: searchTerm, mode: 'insensitive' } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        skip: 0,
        take: 20,
      });
      expect(prismaMock.customer.count).toHaveBeenCalledTimes(1);
    });

    it('should use database indexes for date range queries', async () => {
      await listAppointments(
        appointmentsRequest({
          start_date: '2024-01-01',
          end_date: '2024-12-31',
          status: 'SCHEDULED',
        })
      );

      // The query filters on exactly these columns...
      const args = onlyFindManyArgs();
      expect(Object.keys(args.where).sort()).toEqual(['dateTime', 'status', 'tenantId']);
      expect(args.where.dateTime).toEqual({
        gte: new Date('2024-01-01'),
        lte: new Date('2024-12-31'),
      });
      expect(args.orderBy).toEqual([{ dateTime: 'asc' }]);

      // ...and the schema declares a composite index that covers them, with
      // the range column last.
      const schema = readFileSync(join(process.cwd(), 'prisma', 'schema.prisma'), 'utf8');
      const appointmentModel = schema.match(/^model Appointment \{[\s\S]*?^\}/m)?.[0] ?? '';
      expect(appointmentModel).toContain('@@index([tenantId, status, dateTime])');
    });
  });

  describe('Performance Monitoring', () => {
    it('should record performance metrics', () => {
      const metrics = { responseTime: 120, dbQueryCount: 2 };

      logPerformanceMetrics('appointments.list', metrics, { tenantId: mockTenant.id });

      expect(mockScope.setTag).toHaveBeenCalledWith('category', 'performance');
      expect(mockScope.setTag).toHaveBeenCalledWith('operation', 'appointments.list');
      expect(mockScope.setContext).toHaveBeenCalledWith('performance', {
        operation: 'appointments.list',
        metrics,
        context: { tenantId: mockTenant.id },
      });
      expect(mockScope.setLevel).toHaveBeenCalledWith('info');
      expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
      expect(Sentry.captureMessage).toHaveBeenCalledWith(
        'Performance: appointments.list - 120ms',
        'info'
      );
    });

    it('should track slow queries', () => {
      // At the 1 s threshold or under it, nothing is reported.
      logDatabasePerformance('SELECT * FROM "Appointment"', 100);
      logDatabasePerformance('SELECT * FROM "Appointment"', 1000);
      expect(Sentry.captureMessage).not.toHaveBeenCalled();

      // Over it, the query is recorded as slow with its duration.
      logDatabasePerformance('SELECT * FROM "Appointment"', 1001, { tenantId: mockTenant.id });
      expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
      expect(Sentry.captureMessage).toHaveBeenCalledWith('Slow database query: 1001ms', 'warning');
      expect(mockScope.setTag).toHaveBeenCalledWith('performance', 'slow_query');
      expect(mockScope.setLevel).toHaveBeenLastCalledWith('warning');
      expect(mockScope.setContext).toHaveBeenCalledWith('database', {
        query: 'SELECT * FROM "Appointment"',
        duration: 1001,
        context: { tenantId: mockTenant.id },
      });

      // Over 5 s it escalates.
      logDatabasePerformance('SELECT * FROM "Appointment"', 5001);
      expect(mockScope.setLevel).toHaveBeenLastCalledWith('error');
    });
  });
});
