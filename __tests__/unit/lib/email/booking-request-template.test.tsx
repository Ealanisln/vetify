/**
 * @jest-environment node
 *
 * The booking request email reuses the staff notification template key, but
 * it must read as a request the clinic still has to answer, and it renders
 * text typed into an anonymous public form.
 */
export {};

const mockSend = jest.fn();

jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ emails: { send: mockSend } })),
}));
jest.mock('@/lib/notifications/notification-logger', () => ({
  logEmailSend: jest.fn(),
}));
// react-email's render needs dynamic import (unsupported in Jest's VM); the
// synchronous React renderer produces the same markup for these templates.
jest.mock('@react-email/components', () => {
  const { renderToStaticMarkup } = jest.requireActual('react-dom/server');
  return {
    ...jest.requireActual('@react-email/components'),
    render: jest.fn(async (element: unknown) => renderToStaticMarkup(element)),
  };
});

const request = {
  template: 'appointment-staff-notification' as const,
  to: { email: 'duena@clinica.test', name: 'Laura' },
  subject: 'Nueva solicitud de cita - Firulais',
  tenantId: 'tenant-1',
  timeZone: 'America/Mexico_City',
  data: {
    variant: 'booking-request' as const,
    requestId: 'req-1',
    staffName: 'Laura',
    petName: 'Firulais',
    ownerName: 'Juan García',
    ownerPhone: '55 1234 5678',
    ownerEmail: 'juan@example.com',
    // Mon Dec 28 2026 19:30 in Mexico City = Tue Dec 29 01:30 UTC
    requestedDate: new Date('2026-12-29T01:30:00.000Z'),
    requestedTime: '19:30',
    serviceName: 'Consulta general',
    clinicName: 'Clínica Norte',
    notes: 'Cojea de una pata',
    dashboardUrl: 'https://www.vetify.pro/dashboard',
  },
};

async function htmlFor(data: Partial<typeof request.data> = {}): Promise<string> {
  const { sendEmail } = await import('@/lib/email/email-service');
  await sendEmail({ ...request, data: { ...request.data, ...data } });
  return mockSend.mock.calls.at(-1)[0].html;
}

describe('booking request email', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    mockSend.mockReset();
    mockSend.mockResolvedValue({ data: { id: 'msg-1' }, error: null });
    // Leave NODE_ENV=test dry-run mode so the template is actually rendered
    process.env = { ...originalEnv, NODE_ENV: 'development', RESEND_API_KEY: 're_test_dummy' };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('says it is a request and not a confirmed appointment', async () => {
    const html = await htmlFor();

    expect(html).toContain('Nueva solicitud de cita');
    expect(html).toContain('no es una cita confirmada');
    expect(html).not.toContain('Nueva Cita Asignada');
    expect(html).not.toContain('Se te ha asignado');
  });

  it('shows the contact, pet, service, notes and the dashboard link', async () => {
    const html = await htmlFor();

    expect(html).toContain('Juan García');
    expect(html).toContain('55 1234 5678');
    expect(html).toContain('juan@example.com');
    expect(html).toContain('Firulais');
    expect(html).toContain('Consulta general');
    expect(html).toContain('Cojea de una pata');
    expect(html).toContain('href="https://www.vetify.pro/dashboard"');
  });

  it('shows the preferred date and time in the clinic timezone', async () => {
    const html = await htmlFor();

    expect(html).toContain('lunes, 28 de diciembre de 2026');
    expect(html).toContain('19:30');
  });

  it('says so when the customer gave no date, time or service', async () => {
    const html = await htmlFor({ requestedDate: undefined, requestedTime: undefined, serviceName: undefined });

    expect(html).toContain('Sin fecha preferida');
    expect(html).toContain('Sin hora preferida');
    expect(html).toContain('No especificado');
  });

  it('escapes markup typed into the public form', async () => {
    const html = await htmlFor({
      ownerName: '<script>alert(1)</script>',
      petName: '<img src=x onerror=alert(1)>',
      notes: '<a href="https://evil.test">clic</a>',
    });

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<a href="https://evil.test"');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});
