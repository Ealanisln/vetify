/**
 * @jest-environment node
 *
 * GET /api/appointments/availability, issue #305: for today the slots that
 * already went by must be reported as past, not as occupied.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';
import { GET } from '@/app/api/appointments/availability/route';

jest.mock('@/lib/auth', () => ({ requireAuth: jest.fn() }));
import { requireAuth } from '@/lib/auth';

const TENANT_ID = 'tenant-past';
// A Monday. Mexico City is UTC-6 all year.
const MONDAY = '2026-11-16';

function request(date: string): Request {
  return new Request(`http://localhost:3000/api/appointments/availability?date=${date}`);
}

function useClock(iso: string) {
  jest.useFakeTimers({ now: new Date(iso), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'queueMicrotask'] });
}

describe('GET /api/appointments/availability past slots', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (requireAuth as jest.Mock).mockResolvedValue({
      user: { id: 'user-1' },
      tenant: { id: TENANT_ID, countryCode: 'MX' },
    });
    // 09:00-18:00 without lunch, 30-minute slots: 18 slots
    prismaMock.tenantSettings.findUnique.mockResolvedValue({
      id: 'settings',
      tenantId: TENANT_ID,
      timezone: 'UTC',
      defaultSlotDuration: 30,
      businessHours: [
        { dayOfWeek: 1, isWorkingDay: true, startTime: '09:00', endTime: '18:00', lunchStart: null, lunchEnd: null, slotDuration: 30 },
      ],
    } as any);
    prismaMock.appointment.findMany.mockResolvedValue([]);
  });

  afterEach(() => jest.useRealTimers());

  it('reports a finished day as past, with nothing occupied', async () => {
    useClock('2026-11-17T02:00:00.000Z'); // Monday 20:00 in Mexico City

    const { data } = await (await GET(request(MONDAY))).json();

    expect(data.totalSlots).toBe(18);
    expect(data.availableCount).toBe(0);
    expect(data.pastCount).toBe(18);
    expect(data.occupiedCount).toBe(0);
  });

  it('splits past and occupied slots in the middle of the day', async () => {
    useClock('2026-11-16T16:10:00.000Z'); // Monday 10:10: 09:00, 09:30 and 10:00 are gone
    prismaMock.appointment.findMany.mockResolvedValue([
      { id: 'a-past', dateTime: new Date('2026-11-16T15:00:00.000Z'), duration: 30, staffId: null }, // 09:00
      { id: 'a-next', dateTime: new Date('2026-11-16T21:00:00.000Z'), duration: 30, staffId: null }, // 15:00
    ] as any);

    const { data } = await (await GET(request(MONDAY))).json();

    expect(data.pastCount).toBe(3);
    expect(data.occupiedCount).toBe(1);
    expect(data.availableCount).toBe(14);
    expect(data.pastCount + data.occupiedCount + data.availableCount).toBe(data.totalSlots);
  });

  it('reports no past slots for a future day', async () => {
    useClock('2026-11-10T18:00:00.000Z');

    const { data } = await (await GET(request(MONDAY))).json();

    expect(data.pastCount).toBe(0);
    expect(data.occupiedCount).toBe(0);
    expect(data.availableCount).toBe(18);
  });
});
