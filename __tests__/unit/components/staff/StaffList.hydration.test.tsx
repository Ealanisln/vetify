/**
 * #308: React hydration error #418 on /dashboard/staff.
 *
 * The "Agregado" date was formatted in the timezone of whoever rendered it:
 * UTC on the server, the browser's zone on the client. A member added in the
 * evening (Mexico) got one day on the server and another in the browser, so
 * the hydrated text did not match. The date must depend only on the clinic's
 * timezone.
 */
import { renderToString } from 'react-dom/server';
import StaffList from '@/components/staff/StaffList';

jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

// A zone far from both the CI runner (UTC) and a developer laptop (Mexico), so
// the test fails wherever it runs if the date follows the renderer's zone.
const KIRITIMATI = 'Pacific/Kiritimati'; // UTC+14

const staff = [
  {
    id: 'a',
    name: 'Ana Tarde',
    position: 'VETERINARIAN',
    email: 'ana@example.com',
    isActive: true,
    userId: 'kp_1',
    invitation: null,
    // Noon UTC on Dec 21 is 02:00 on Dec 22 in Kiritimati
    createdAt: new Date('2026-12-21T12:00:00.000Z'),
    updatedAt: new Date('2026-12-21T12:00:00.000Z'),
    _count: { appointments: 0, medicalHistories: 0, medicalOrders: 0, Sale: 0 },
  },
];

const pagination = { total: 1, page: 1, limit: 20, totalPages: 1 };

describe('StaffList server/client markup (#308)', () => {
  it('formats the "Agregado" date in the clinic timezone, not the renderer\'s', () => {
    const html = renderToString(
      <StaffList initialStaff={staff} pagination={pagination} timeZone={KIRITIMATI} />
    );

    expect(html).toContain('22 dic 2026');
    expect(html).not.toContain('21 dic 2026');
  });

  it('falls back to the default clinic timezone when none is given', () => {
    const lateEvening = [{ ...staff[0], createdAt: new Date('2026-12-21T02:30:00.000Z') }];

    const html = renderToString(<StaffList initialStaff={lateEvening} pagination={pagination} />);

    // 20:30 on Dec 20 in Mexico City, already Dec 21 for a server in UTC
    expect(html).toContain('20 dic 2026');
  });
});
