/**
 * @jest-environment node
 *
 * Issue #318: the location report filtered appointments by a status that is
 * not part of the AppointmentStatus enum, so Prisma rejected the query and the
 * screen never loaded.
 */

jest.mock('server-only', () => ({}), { virtual: true });

jest.mock('@/lib/prisma', () => ({
  prisma: {
    appointment: { count: jest.fn() },
    customer: { count: jest.fn() },
    staff: { count: jest.fn() },
  },
}));

jest.mock('@/lib/locations', () => ({
  getStaffLocationIds: jest.fn(),
}));

import { prisma } from '@/lib/prisma';
import { getLocationPerformanceMetrics } from '@/lib/reports-location';

const appointmentCount = prisma.appointment.count as jest.Mock;
const customerCount = prisma.customer.count as jest.Mock;
const staffCount = prisma.staff.count as jest.Mock;

// jest.setup.cjs replaces @prisma/client with a stub, so read the real enum.
const VALID_STATUSES = Object.values(
  jest.requireActual<typeof import('@prisma/client')>('@prisma/client').AppointmentStatus
) as string[];

/** Flattens `status: 'X'` and `status: { in: [...] }` into a list of statuses. */
function statusesOf(where: { status?: unknown }): string[] {
  const { status } = where;
  if (status === undefined) return [];
  if (typeof status === 'string') return [status];
  return (status as { in: string[] }).in;
}

describe('getLocationPerformanceMetrics (#318)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    customerCount.mockResolvedValue(0);
    staffCount.mockResolvedValue(0);
    appointmentCount.mockImplementation(async ({ where }) => {
      const statuses = statusesOf(where);
      // Mimic Prisma: an unknown enum value rejects the whole query.
      const invalid = statuses.find((status) => !VALID_STATUSES.includes(status));
      if (invalid) {
        throw new Error(
          `Invalid value for argument \`status\`. Expected AppointmentStatus. Got ${invalid}`
        );
      }
      if (statuses.length === 0) return 10;
      if (statuses.includes('COMPLETED')) return 5;
      if (statuses.includes('NO_SHOW')) return 1;
      return statuses.length * 2;
    });
  });

  it('only filters appointments by statuses that exist in the enum', async () => {
    await expect(
      getLocationPerformanceMetrics('tenant-1', 'location-1')
    ).resolves.toBeDefined();

    const usedStatuses = appointmentCount.mock.calls.flatMap(([args]) =>
      statusesOf(args.where)
    );
    for (const status of usedStatuses) {
      expect(VALID_STATUSES).toContain(status);
    }
  });

  it('counts both client and clinic cancellations as cancelled', async () => {
    const metrics = await getLocationPerformanceMetrics('tenant-1', 'location-1');

    const cancelledCall = appointmentCount.mock.calls.find(([args]) =>
      statusesOf(args.where).some((status) => status.startsWith('CANCELLED'))
    );
    expect(cancelledCall).toBeDefined();
    expect(statusesOf(cancelledCall![0].where).sort()).toEqual([
      'CANCELLED_CLIENT',
      'CANCELLED_CLINIC',
    ]);
    expect(metrics.appointments).toMatchObject({
      total: 10,
      completed: 5,
      cancelled: 4,
      noShow: 1,
    });
  });
});
