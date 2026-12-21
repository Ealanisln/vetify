/**
 * @jest-environment jsdom
 */
import { render, screen } from '@testing-library/react';

jest.mock('@/lib/auth', () => ({
  requireAuth: jest.fn(),
}));
jest.mock('@/lib/dashboard', () => ({
  getDashboardStats: jest.fn(),
}));
jest.mock('@/lib/booking-requests', () => ({
  ...jest.requireActual('@/lib/booking-requests'),
  getPendingBookingRequests: jest.fn(),
  canManageBookingRequests: jest.fn(),
}));
jest.mock('@/lib/subscription/display', () => ({
  getPlanDisplay: () => ({ label: 'Prueba gratuita' }),
}));
jest.mock('@/components/dashboard', () => ({
  StatsCard: ({ title }: { title: string }) => <div data-testid="stats-card">{title}</div>,
  RecentPetsCard: jest.requireActual('@/components/dashboard/RecentPetsCard').RecentPetsCard,
  UpcomingAppointmentsCard: () => <div data-testid="upcoming-appointments" />,
  SubscriptionNotifications: () => null,
  WelcomeBanner: ({ showFirstPetCta }: { showFirstPetCta?: boolean }) => (
    <div data-testid="welcome-banner" data-show-first-pet-cta={String(showFirstPetCta)} />
  ),
  FirstRunCard: jest.requireActual('@/components/dashboard/FirstRunCard').FirstRunCard,
  PendingBookingRequestsCard: jest.requireActual('@/components/dashboard/PendingBookingRequestsCard')
    .PendingBookingRequestsCard,
}));
jest.mock('@/components/subscription', () => ({
  PlanLimitsDisplay: () => <div data-testid="plan-limits" />,
}));

import { requireAuth } from '@/lib/auth';
import { getDashboardStats } from '@/lib/dashboard';
import { canManageBookingRequests, getPendingBookingRequests } from '@/lib/booking-requests';
import DashboardPage from '@/app/dashboard/page';

const mockRequireAuth = requireAuth as jest.Mock;
const mockGetDashboardStats = getDashboardStats as jest.Mock;
const mockGetPendingBookingRequests = getPendingBookingRequests as jest.Mock;
const mockCanManageBookingRequests = canManageBookingRequests as jest.Mock;

beforeEach(() => {
  mockGetPendingBookingRequests.mockResolvedValue({ count: 0, rows: [] });
  mockCanManageBookingRequests.mockResolvedValue(true);
});

const tenant = {
  id: 'tenant-1',
  name: 'Clínica Test',
  isTrialPeriod: true,
  trialEndsAt: null,
  stripeSubscriptionId: null,
  planName: null,
  tenantSubscription: null,
};

function statsWith(totalPets: number) {
  return {
    totalPets,
    totalAppointments: 0,
    planLimits: { maxPets: 500 },
    recentPets: [],
    upcomingAppointments: [],
  };
}

async function renderPage() {
  const page = await DashboardPage();
  return render(page);
}

describe('DashboardPage first-run guidance', () => {
  beforeEach(() => {
    mockRequireAuth.mockResolvedValue({ user: { firstName: 'Ana', name: 'Ana' }, tenant });
  });

  describe('when the tenant has no pets', () => {
    beforeEach(() => {
      mockGetDashboardStats.mockResolvedValue(statsWith(0));
    });

    it('renders the first-run card above the stats grid', async () => {
      await renderPage();

      const heading = screen.getByRole('heading', { name: 'Registra tu primera mascota' });
      const firstStat = screen.getAllByTestId('stats-card')[0];
      expect(heading.compareDocumentPosition(firstStat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getAllByTestId('stats-card')).toHaveLength(3);
    });

    it('keeps the first-run card as the only first-pet CTA outside the quick actions', async () => {
      await renderPage();

      expect(screen.getByText('No hay mascotas registradas aún')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Registrar primera mascota' })).not.toBeInTheDocument();
      expect(screen.getByTestId('welcome-banner')).toHaveAttribute('data-show-first-pet-cta', 'false');
      expect(screen.getByRole('link', { name: 'Registrar mascota' })).toHaveAttribute('href', '/dashboard/pets/new');
    });

    it('redirects the appointment quick action to pet registration', async () => {
      await renderPage();

      const hint = screen.getByRole('link', { name: /Registra una mascota primero/ });
      expect(hint).toHaveAttribute('href', '/dashboard/pets/new');
      expect(screen.queryByText('Nueva Cita')).not.toBeInTheDocument();
    });
  });

  describe('when the tenant already has pets', () => {
    beforeEach(() => {
      mockGetDashboardStats.mockResolvedValue(statsWith(3));
    });

    it('does not render the first-run card', async () => {
      await renderPage();

      expect(screen.queryByRole('heading', { name: 'Registra tu primera mascota' })).not.toBeInTheDocument();
    });

    it('lets the welcome banner keep its first-pet CTA', async () => {
      await renderPage();

      expect(screen.getByTestId('welcome-banner')).toHaveAttribute('data-show-first-pet-cta', 'true');
    });

    it('keeps the regular appointment quick action', async () => {
      await renderPage();

      const quickAction = screen.getByRole('link', { name: /Nueva Cita/ });
      expect(quickAction).toHaveAttribute('href', '/dashboard/appointments/new');
      expect(screen.queryByText(/Registra una mascota primero/)).not.toBeInTheDocument();
    });
  });
});

describe('DashboardPage pending booking requests', () => {
  beforeEach(() => {
    mockRequireAuth.mockResolvedValue({ user: { id: 'user-1', firstName: 'Ana', name: 'Ana' }, tenant });
    mockGetDashboardStats.mockResolvedValue({ ...statsWith(3), timeZone: 'America/Mexico_City' });
  });

  it('hides the block when nothing is pending', async () => {
    await renderPage();

    expect(screen.queryByRole('heading', { name: 'Solicitudes de cita pendientes' })).not.toBeInTheDocument();
  });

  it('shows the pending requests of the clinic with their counter', async () => {
    mockGetPendingBookingRequests.mockResolvedValue({
      count: 4,
      rows: [
        {
          id: 'req-1',
          petName: 'Firulais',
          service: 'Consulta general',
          preferredDate: new Date('2026-12-28T00:00:00.000Z'),
          preferredTime: '19:30',
          notes: 'Cojea de una pata',
          reviewNotes: null,
          createdAt: new Date('2026-12-21T22:40:00.000Z'),
          customer: { name: 'Juan García', phone: '55 1234 5678', email: null },
        },
      ],
    });

    await renderPage();

    expect(mockGetPendingBookingRequests).toHaveBeenCalledWith('tenant-1');
    expect(mockCanManageBookingRequests).toHaveBeenCalledWith('user-1');
    expect(screen.getByRole('heading', { name: 'Solicitudes de cita pendientes' })).toBeInTheDocument();
    expect(screen.getByTestId('pending-booking-requests-count')).toHaveTextContent('4');
    expect(screen.getByText('Juan García')).toBeInTheDocument();
    expect(screen.getByText(/28 (de )?dic.*19:30/)).toBeInTheDocument();
  });
});
