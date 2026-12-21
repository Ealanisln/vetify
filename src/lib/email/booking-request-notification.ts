/**
 * Tells a clinic that someone sent a request from its public booking page.
 *
 * Recipients are the clinic's owner (its first user) and its active
 * administrators and managers, one email per address. Everything in the
 * notice except the clinic's own data was typed into an anonymous form.
 */
import { prisma } from '@/lib/prisma';
import { getAppUrl } from '@/lib/app-url';
import { clinicDateTime, parseClinicDate } from '@/lib/clinic-timezone';
import { ADMIN_POSITIONS } from '@/lib/staff-permissions';
import { sendEmail } from './email-service';
import type { BookingRequestNotificationData } from './types';

/**
 * Upper bound on the emails one request can send, whatever the size of the
 * clinic's staff list.
 */
export const MAX_BOOKING_REQUEST_RECIPIENTS = 10;

export interface BookingRequestNotice {
  tenantId: string;
  clinicName: string;
  timeZone: string;
  requestId: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  petName: string;
  service?: string;
  /** As submitted: a clinic calendar date (yyyy-MM-dd) or a timestamp */
  preferredDate?: string;
  /** As submitted: clinic wall-clock time, HH:mm */
  preferredTime?: string;
  notes?: string;
}

interface Recipient {
  email: string;
  name: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F]+/g;

/**
 * Form input as one line of plain text of bounded length. The template
 * escapes HTML; this keeps line breaks out of the subject and stops a huge
 * field from becoming a huge email.
 */
function plainText(value: string | undefined, maxLength: number): string | undefined {
  const text = value?.replace(CONTROL_CHARACTERS, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/** Owner first, then administrators; one entry per address, case-insensitive. */
export async function getBookingRequestRecipients(tenantId: string): Promise<Recipient[]> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      // The owner is the first user who joined the clinic (see isTenantOwner)
      users: {
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: { email: true, firstName: true, name: true, isActive: true },
      },
      staff: {
        where: { isActive: true, position: { in: ADMIN_POSITIONS }, email: { not: null } },
        orderBy: { createdAt: 'asc' },
        select: { name: true, email: true },
      },
    },
  });

  const owner = tenant?.users?.[0];
  const candidates = [
    ...(owner?.isActive ? [{ email: owner.email, name: owner.firstName || owner.name }] : []),
    ...(tenant?.staff ?? []),
  ];

  const seen = new Set<string>();
  const recipients: Recipient[] = [];
  for (const candidate of candidates) {
    const email = candidate.email?.trim().toLowerCase();
    if (!email || !EMAIL_PATTERN.test(email) || seen.has(email)) continue;
    seen.add(email);
    recipients.push({ email, name: candidate.name?.trim() || 'equipo' });
  }
  return recipients.slice(0, MAX_BOOKING_REQUEST_RECIPIENTS);
}

/**
 * Sends the notice to every recipient. Never throws: a recipient that fails
 * is counted and logged, and the rest still get their email.
 */
export async function notifyClinicOfBookingRequest(
  notice: BookingRequestNotice
): Promise<{ sent: number; failed: number }> {
  const recipients = await getBookingRequestRecipients(notice.tenantId);
  if (recipients.length === 0) {
    console.warn(`[BOOKING_REQUEST] No owner or administrator email for tenant ${notice.tenantId}`);
    return { sent: 0, failed: 0 };
  }

  // Noon of the requested clinic day: the date-only label survives formatting
  const clinicDate = notice.preferredDate
    ? parseClinicDate(notice.preferredDate, notice.timeZone)
    : null;
  const requestedDate = clinicDate
    ? clinicDateTime(clinicDate, '12:00', notice.timeZone)
    : undefined;
  const requestedTime =
    notice.preferredTime && TIME_PATTERN.test(notice.preferredTime)
      ? notice.preferredTime
      : undefined;

  const petName = plainText(notice.petName, 60) ?? 'Mascota';
  const shared = {
    variant: 'booking-request' as const,
    requestId: notice.requestId,
    petName,
    ownerName: plainText(notice.customerName, 100) ?? 'Sin nombre',
    ownerPhone: plainText(notice.customerPhone, 40),
    ownerEmail: plainText(notice.customerEmail, 254),
    requestedDate,
    requestedTime,
    serviceName: plainText(notice.service, 100),
    clinicName: notice.clinicName,
    notes: plainText(notice.notes, 1000),
    dashboardUrl: `${getAppUrl()}/dashboard`,
  };

  let sent = 0;
  let failed = 0;
  for (const recipient of recipients) {
    const email: BookingRequestNotificationData = {
      template: 'appointment-staff-notification',
      to: recipient,
      subject: `Nueva solicitud de cita - ${petName}`,
      tenantId: notice.tenantId,
      timeZone: notice.timeZone,
      data: { ...shared, staffName: recipient.name },
    };
    try {
      const result = await sendEmail(email);
      if (result.success) {
        sent += 1;
      } else {
        failed += 1;
      }
    } catch (error) {
      failed += 1;
      console.error('[BOOKING_REQUEST] Failed to notify a recipient:', error);
    }
  }
  return { sent, failed };
}
