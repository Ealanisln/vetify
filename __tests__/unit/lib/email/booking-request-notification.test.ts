/**
 * @jest-environment node
 *
 * A public booking request must reach the clinic: its owner and its active
 * administrators, one email per address, built from anonymous form input.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../../mocks/prisma';

jest.mock('@/lib/email/email-service', () => ({
  sendEmail: jest.fn(),
}));

import { sendEmail } from '@/lib/email/email-service';
import {
  MAX_BOOKING_REQUEST_RECIPIENTS,
  notifyClinicOfBookingRequest,
} from '@/lib/email/booking-request-notification';

const mockSendEmail = sendEmail as jest.Mock;

const notice = {
  tenantId: 'tenant-1',
  clinicName: 'Clínica Norte',
  timeZone: 'America/Mexico_City',
  requestId: 'req-1',
  customerName: 'Juan García',
  customerPhone: '55 1234 5678',
  customerEmail: 'juan@example.com',
  petName: 'Firulais',
  service: 'Consulta general',
  preferredDate: '2026-12-28',
  preferredTime: '19:30',
  notes: 'Cojea de una pata',
};

function clinicWith({ users = [], staff = [] }: { users?: any[]; staff?: any[] }) {
  prismaMock.tenant.findUnique.mockResolvedValue({ users, staff } as any);
}

const owner = { email: 'duena@clinica.test', firstName: 'Laura', name: 'Laura Díaz', isActive: true };

describe('notifyClinicOfBookingRequest', () => {
  let consoleSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockSendEmail.mockReset();
    mockSendEmail.mockResolvedValue({ success: true, messageId: 'msg-1' });
    consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('emails the owner and every active administrator, one email per address', async () => {
    clinicWith({
      users: [owner],
      staff: [
        { name: 'Laura Díaz', email: 'Duena@Clinica.test' }, // the owner's own staff row
        { name: 'Marco Gerente', email: 'marco@clinica.test' },
        { name: 'Marco otra vez', email: ' marco@clinica.test ' },
      ],
    });

    const result = await notifyClinicOfBookingRequest(notice);

    const recipients = mockSendEmail.mock.calls.map(([email]) => email.to.email);
    expect(recipients).toEqual(['duena@clinica.test', 'marco@clinica.test']);
    expect(result).toEqual({ sent: 2, failed: 0 });
  });

  it('only asks for the first user and for active staff in admin positions', async () => {
    clinicWith({ users: [owner] });

    await notifyClinicOfBookingRequest(notice);

    const query = prismaMock.tenant.findUnique.mock.calls[0][0] as any;
    expect(query.where).toEqual({ id: 'tenant-1' });
    expect(query.select.users).toMatchObject({ orderBy: { createdAt: 'asc' }, take: 1 });
    expect(query.select.staff.where).toMatchObject({
      isActive: true,
      position: { in: ['MANAGER', 'Administrador'] },
    });
  });

  it('skips an owner whose user is deactivated', async () => {
    clinicWith({
      users: [{ ...owner, isActive: false }],
      staff: [{ name: 'Marco', email: 'marco@clinica.test' }],
    });

    await notifyClinicOfBookingRequest(notice);

    expect(mockSendEmail.mock.calls.map(([email]) => email.to.email)).toEqual(['marco@clinica.test']);
  });

  it('reuses the staff notification template as a booking request', async () => {
    clinicWith({ users: [owner] });

    await notifyClinicOfBookingRequest(notice);

    const email = mockSendEmail.mock.calls[0][0];
    expect(email.template).toBe('appointment-staff-notification');
    expect(email.tenantId).toBe('tenant-1');
    expect(email.timeZone).toBe('America/Mexico_City');
    expect(email.subject).toBe('Nueva solicitud de cita - Firulais');
    expect(email.data).toMatchObject({
      variant: 'booking-request',
      requestId: 'req-1',
      staffName: 'Laura',
      ownerName: 'Juan García',
      ownerPhone: '55 1234 5678',
      ownerEmail: 'juan@example.com',
      petName: 'Firulais',
      serviceName: 'Consulta general',
      requestedTime: '19:30',
      clinicName: 'Clínica Norte',
      notes: 'Cojea de una pata',
    });
    expect(email.data.dashboardUrl).toMatch(/\/dashboard$/);
  });

  it('keeps the requested calendar day in the clinic timezone', async () => {
    clinicWith({ users: [owner] });

    await notifyClinicOfBookingRequest(notice);

    const { requestedDate } = mockSendEmail.mock.calls[0][0].data;
    const day = (requestedDate as Date).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    expect(day).toBe('2026-12-28');
  });

  it('leaves out a date or time it cannot read', async () => {
    clinicWith({ users: [owner] });

    await notifyClinicOfBookingRequest({ ...notice, preferredDate: 'mañana', preferredTime: 'por la tarde' });

    const { data } = mockSendEmail.mock.calls[0][0];
    expect(data.requestedDate).toBeUndefined();
    expect(data.requestedTime).toBeUndefined();
  });

  it('strips control characters and caps the length of form input', async () => {
    clinicWith({ users: [owner] });

    await notifyClinicOfBookingRequest({
      ...notice,
      petName: 'Firu\r\nBcc: victima@example.com',
      notes: 'x'.repeat(5000),
    });

    const email = mockSendEmail.mock.calls[0][0];
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.data.petName).not.toMatch(/[\r\n]/);
    expect(email.data.notes.length).toBeLessThanOrEqual(1000);
  });

  it('keeps sending when one address fails, and never throws', async () => {
    clinicWith({
      users: [owner],
      staff: [
        { name: 'Marco', email: 'marco@clinica.test' },
        { name: 'Sara', email: 'sara@clinica.test' },
      ],
    });
    mockSendEmail
      .mockResolvedValueOnce({ success: false, error: 'bounced' })
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ success: true, messageId: 'msg-3' });

    const result = await notifyClinicOfBookingRequest(notice);

    expect(mockSendEmail).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ sent: 1, failed: 2 });
  });

  it('sends nothing when the clinic has nobody to notify', async () => {
    clinicWith({ users: [], staff: [{ name: 'Sin correo', email: null }] });

    const result = await notifyClinicOfBookingRequest(notice);

    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, failed: 0 });
  });

  it('caps how many emails one request can send', async () => {
    clinicWith({
      users: [owner],
      staff: Array.from({ length: 30 }, (_, i) => ({ name: `Admin ${i}`, email: `admin${i}@clinica.test` })),
    });

    await notifyClinicOfBookingRequest(notice);

    expect(mockSendEmail).toHaveBeenCalledTimes(MAX_BOOKING_REQUEST_RECIPIENTS);
  });
});
