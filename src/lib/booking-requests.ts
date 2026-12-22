/**
 * Pending requests from the public booking page, for the dashboard home.
 *
 * A request is not an appointment: a customer asked for one and the clinic
 * still has to answer. Staff resolve it as attended or discarded with the
 * existing AppointmentRequestStatus values:
 * - attended  -> CONFIRMED: the clinic took the request and followed up.
 *   Not CONVERTED_TO_APPOINTMENT, because no appointment is created or linked
 *   here; staff book it on the calendar themselves.
 * - discarded -> REJECTED: the clinic turned it down (spam, duplicate, no
 *   answer). Not CANCELLED, which reads as the customer backing out.
 */
import type { AppointmentRequestStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { DEFAULT_CLINIC_TIME_ZONE } from '@/lib/clinic-timezone';
import { canAccess } from '@/lib/staff-permissions';

export type BookingRequestAction = 'attend' | 'discard';

export const BOOKING_REQUEST_ACTION_STATUS: Record<BookingRequestAction, AppointmentRequestStatus> = {
  attend: 'CONFIRMED',
  discard: 'REJECTED',
};

/** How many requests the dashboard home lists; the counter shows the total */
export const DASHBOARD_BOOKING_REQUEST_LIMIT = 5;

const LOCALE = 'es-MX';

export interface PendingBookingRequestRow {
  id: string;
  petName: string;
  service: string | null;
  preferredDate: Date | null;
  preferredTime: string | null;
  notes: string | null;
  reviewNotes: string | null;
  createdAt: Date;
  customer: { name: string; phone: string | null; email: string | null };
}

/** A request ready to render: every date is already a clinic-local label */
export interface BookingRequestItem {
  id: string;
  customerName: string;
  customerPhone: string | null;
  customerEmail: string | null;
  petName: string;
  service: string | null;
  requestedFor: string | null;
  receivedAt: string;
  notes: string | null;
  reviewNotes: string | null;
}

/**
 * Total of PENDING requests of the clinic and the newest ones. A failed query
 * hides the block instead of breaking the dashboard home.
 */
export async function getPendingBookingRequests(
  tenantId: string,
  limit: number = DASHBOARD_BOOKING_REQUEST_LIMIT
): Promise<{ count: number; rows: PendingBookingRequestRow[] }> {
  const where = { tenantId, status: 'PENDING' as const };
  try {
    const [count, rows] = await Promise.all([
      prisma.appointmentRequest.count({ where }),
      prisma.appointmentRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
          id: true,
          petName: true,
          service: true,
          preferredDate: true,
          preferredTime: true,
          notes: true,
          reviewNotes: true,
          createdAt: true,
          customer: { select: { name: true, phone: true, email: true } },
        },
      }),
    ]);
    return { count, rows };
  } catch (error) {
    console.error('[BOOKING_REQUESTS] Failed to load pending requests:', error);
    return { count: 0, rows: [] };
  }
}

/**
 * "lun 28 de dic, 19:30". The public form sends a date-only value, stored as UTC
 * midnight: that one is read in UTC so it stays on the day the customer
 * picked. Any other instant is shown on the clinic's calendar day. The time is
 * the clinic wall-clock label as typed.
 */
export function formatRequestedFor(
  preferredDate: Date | string | null,
  preferredTime: string | null,
  timeZone: string
): string | null {
  const time = preferredTime?.trim() || null;
  if (!preferredDate) return time;

  const date = new Date(preferredDate);
  if (isNaN(date.getTime())) return time;
  const isDateOnly = date.getTime() % 86_400_000 === 0;
  const day = date.toLocaleDateString(LOCALE, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: isDateOnly ? 'UTC' : timeZone,
  });
  return time ? `${day}, ${time}` : day;
}

function formatReceivedAt(createdAt: Date | string, timeZone: string): string {
  const date = new Date(createdAt);
  const day = date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', timeZone });
  const time = date.toLocaleTimeString(LOCALE, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  });
  return `${day}, ${time}`;
}

export function toBookingRequestItems(
  rows: PendingBookingRequestRow[],
  timeZone: string | undefined
): BookingRequestItem[] {
  const zone = timeZone || DEFAULT_CLINIC_TIME_ZONE;
  return rows.map((row) => ({
    id: row.id,
    customerName: row.customer.name,
    customerPhone: row.customer.phone,
    customerEmail: row.customer.email,
    petName: row.petName,
    service: row.service,
    requestedFor: formatRequestedFor(row.preferredDate, row.preferredTime, zone),
    receivedAt: formatReceivedAt(row.createdAt, zone),
    notes: row.notes,
    reviewNotes: row.reviewNotes,
  }));
}

/**
 * Resolves a PENDING request of the clinic. False when there is nothing to
 * resolve: the id belongs to another clinic, does not exist, or the request
 * was already resolved.
 */
export async function resolveBookingRequest(
  tenantId: string,
  requestId: string,
  action: BookingRequestAction
): Promise<boolean> {
  const { count } = await prisma.appointmentRequest.updateMany({
    where: { id: requestId, tenantId, status: 'PENDING' },
    data: { status: BOOKING_REQUEST_ACTION_STATUS[action] },
  });
  return count > 0;
}

/**
 * Whether to offer the attend/discard buttons. The API enforces the same
 * permission (requirePermission('appointments', 'write')); this only keeps
 * buttons that would fail off the screen. A user without a staff record is
 * the clinic owner.
 */
export async function canManageBookingRequests(userId: string): Promise<boolean> {
  try {
    const staff = await prisma.staff.findUnique({
      where: { userId },
      select: { position: true },
    });
    return !staff || canAccess(staff.position, 'appointments', 'write');
  } catch (error) {
    console.error('[BOOKING_REQUESTS] Failed to check the permission:', error);
    return false;
  }
}
