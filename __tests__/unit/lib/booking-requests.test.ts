/**
 * @jest-environment node
 *
 * Pending public booking requests for the dashboard home: always scoped to
 * the clinic, and resolved with the existing AppointmentRequestStatus values.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';
import {
  canManageBookingRequests,
  formatRequestedFor,
  getPendingBookingRequests,
  resolveBookingRequest,
  toBookingRequestItems,
} from '@/lib/booking-requests';

const TZ = 'America/Mexico_City';

const row = {
  id: 'req-1',
  petName: 'Firulais',
  service: 'Consulta general',
  // The form sends a date-only value, stored as UTC midnight
  preferredDate: new Date('2026-12-28T00:00:00.000Z'),
  preferredTime: '19:30',
  notes: 'Cojea de una pata',
  reviewNotes: null,
  // Mon Dec 21 2026 16:40 in Mexico City
  createdAt: new Date('2026-12-21T22:40:00.000Z'),
  customer: { name: 'Juan García', phone: '55 1234 5678', email: 'juan@example.com' },
};

describe('getPendingBookingRequests', () => {
  it('counts and lists only the PENDING requests of the clinic', async () => {
    prismaMock.appointmentRequest.count.mockResolvedValue(7);
    prismaMock.appointmentRequest.findMany.mockResolvedValue([row] as any);

    const result = await getPendingBookingRequests('tenant-1', 5);

    expect(result).toEqual({ count: 7, rows: [row] });
    const where = { tenantId: 'tenant-1', status: 'PENDING' };
    expect(prismaMock.appointmentRequest.count).toHaveBeenCalledWith({ where });
    const query = prismaMock.appointmentRequest.findMany.mock.calls[0][0] as any;
    expect(query.where).toEqual(where);
    expect(query.take).toBe(5);
    expect(query.orderBy).toEqual({ createdAt: 'desc' });
  });

  it('shows nothing instead of breaking the dashboard when the query fails', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    prismaMock.appointmentRequest.count.mockRejectedValue(new Error('db down'));
    prismaMock.appointmentRequest.findMany.mockResolvedValue([]);

    await expect(getPendingBookingRequests('tenant-1')).resolves.toEqual({ count: 0, rows: [] });
    consoleSpy.mockRestore();
  });
});

describe('toBookingRequestItems', () => {
  it('formats the requested day as the customer picked it and the arrival in clinic time', () => {
    const [item] = toBookingRequestItems([row] as any, TZ);

    expect(item).toMatchObject({
      id: 'req-1',
      customerName: 'Juan García',
      customerPhone: '55 1234 5678',
      customerEmail: 'juan@example.com',
      petName: 'Firulais',
      service: 'Consulta general',
      notes: 'Cojea de una pata',
    });
    expect(item.requestedFor).toMatch(/lun.* 28 (de )?dic.*19:30/);
    expect(item.receivedAt).toMatch(/21 (de )?dic.*16:40/);
  });
});

describe('formatRequestedFor', () => {
  it('keeps a date-only request on its own calendar day', () => {
    // UTC midnight is still Dec 27 in Mexico City; the customer picked Dec 28
    expect(formatRequestedFor(new Date('2026-12-28T00:00:00.000Z'), null, TZ)).toMatch(/28 (de )?dic/);
  });

  it('shows a full timestamp on the clinic day', () => {
    expect(formatRequestedFor(new Date('2026-12-29T01:30:00.000Z'), null, TZ)).toMatch(/28 (de )?dic/);
  });

  it('handles a time without a date, and neither', () => {
    expect(formatRequestedFor(null, '10:00', TZ)).toBe('10:00');
    expect(formatRequestedFor(null, null, TZ)).toBeNull();
  });
});

describe('resolveBookingRequest', () => {
  it('marks a pending request of the clinic as attended (CONFIRMED)', async () => {
    prismaMock.appointmentRequest.updateMany.mockResolvedValue({ count: 1 });

    await expect(resolveBookingRequest('tenant-1', 'req-1', 'attend')).resolves.toBe(true);
    expect(prismaMock.appointmentRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'req-1', tenantId: 'tenant-1', status: 'PENDING' },
      data: { status: 'CONFIRMED' },
    });
  });

  it('discards with REJECTED', async () => {
    prismaMock.appointmentRequest.updateMany.mockResolvedValue({ count: 1 });

    await resolveBookingRequest('tenant-1', 'req-1', 'discard');

    expect((prismaMock.appointmentRequest.updateMany.mock.calls[0][0] as any).data).toEqual({ status: 'REJECTED' });
  });

  it('reports false for a request of another clinic or one already resolved', async () => {
    prismaMock.appointmentRequest.updateMany.mockResolvedValue({ count: 0 });

    await expect(resolveBookingRequest('tenant-2', 'req-1', 'attend')).resolves.toBe(false);
  });
});

describe('canManageBookingRequests', () => {
  it('lets positions that can write appointments resolve requests', async () => {
    prismaMock.staff.findUnique.mockResolvedValue({ position: 'RECEPTIONIST' } as any);
    await expect(canManageBookingRequests('user-1')).resolves.toBe(true);
  });

  it('keeps read-only positions from resolving them', async () => {
    prismaMock.staff.findUnique.mockResolvedValue({ position: 'GROOMER' } as any);
    await expect(canManageBookingRequests('user-1')).resolves.toBe(false);
  });

  it('treats a user without a staff record as the owner', async () => {
    prismaMock.staff.findUnique.mockResolvedValue(null);
    await expect(canManageBookingRequests('user-1')).resolves.toBe(true);
  });
});
