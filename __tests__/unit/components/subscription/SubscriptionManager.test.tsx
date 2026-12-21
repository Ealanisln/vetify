/**
 * @jest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import type { Tenant } from '@prisma/client';

const mockRouterRefresh = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: mockRouterRefresh }),
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

jest.mock('@/lib/payments/actions', () => ({
  redirectToCustomerPortal: jest.fn(),
}));

import { SubscriptionManager } from '@/components/subscription/SubscriptionManager';

const createMockTenant = (overrides: Partial<Tenant> = {}): Tenant =>
  ({
    id: 'tenant_123',
    name: 'Test Clinic',
    slug: 'test-clinic',
    planType: 'PROFESIONAL',
    planName: 'Plan Profesional',
    subscriptionStatus: 'ACTIVE',
    isTrialPeriod: false,
    trialEndsAt: null,
    // Relative to now: a fixed date turns this ACTIVE fixture into an
    // expired subscription once the calendar passes it.
    subscriptionEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    stripeCustomerId: 'cus_123',
    stripeSubscriptionId: 'sub_123',
    stripeProductId: 'prod_123',
    createdAt: new Date('2025-01-01'),
    updatedAt: new Date('2025-01-01'),
    status: 'ACTIVE',
    ...overrides,
  }) as Tenant;

describe('SubscriptionManager — scheduled cancellation state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows the active state when there is no scheduled cancellation', () => {
    const tenant = Object.assign(createMockTenant(), {
      tenantSubscription: { cancelAtPeriodEnd: false },
    });

    render(<SubscriptionManager tenant={tenant} isActiveSubscription={true} />);

    expect(screen.getByRole('heading', { name: 'Activa' })).toBeInTheDocument();
    expect(screen.getByText('Renueva')).toBeInTheDocument();
  });

  it('shows the scheduled-cancellation state when cancelAtPeriodEnd is true', () => {
    const tenant = Object.assign(createMockTenant(), {
      tenantSubscription: { cancelAtPeriodEnd: true },
    });

    render(<SubscriptionManager tenant={tenant} isActiveSubscription={true} />);

    expect(screen.getByRole('heading', { name: 'Cancelación programada' })).toBeInTheDocument();
    expect(screen.getByText('Termina')).toBeInTheDocument();
    expect(screen.queryByText('Renueva')).not.toBeInTheDocument();
    expect(screen.queryByText('Activa')).not.toBeInTheDocument();
  });
});

describe('SubscriptionManager — payment grace period', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const NOW = new Date('2026-12-21T18:00:00.000Z');
  // Charge was due 2026-12-18 03:00 UTC: access ends 2026-12-25 03:00 UTC,
  // December 24 (21:00) in Mexico City.
  const periodStart = new Date('2026-12-18T03:00:00.000Z');

  const pastDueTenant = (currentPeriodStart: Date) =>
    Object.assign(
      createMockTenant({
        subscriptionStatus: 'PAST_DUE',
        subscriptionEndsAt: new Date(currentPeriodStart.getTime() + 30 * DAY),
        countryCode: 'MX',
      }),
      { tenantSubscription: { cancelAtPeriodEnd: false, currentPeriodStart } }
    );

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now: NOW, doNotFake: ['setTimeout', 'setInterval', 'queueMicrotask', 'nextTick'] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('tells the clinic until when it keeps access and offers the payment portal', () => {
    render(<SubscriptionManager tenant={pastDueTenant(periodStart)} isActiveSubscription={true} />);

    expect(screen.getByRole('heading', { name: 'Pago Vencido' })).toBeInTheDocument();
    expect(screen.getByText(/Conservas el acceso completo hasta el/)).toBeInTheDocument();
    expect(screen.getByText('24 de diciembre de 2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Actualizar Pago/ })).toBeInTheDocument();
  });

  it('shows no deadline once the 7 days are over', () => {
    const longAgo = new Date(NOW.getTime() - 8 * DAY);

    render(<SubscriptionManager tenant={pastDueTenant(longAgo)} isActiveSubscription={false} />);

    expect(screen.getByRole('heading', { name: 'Pago Vencido' })).toBeInTheDocument();
    expect(screen.queryByText(/Conservas el acceso completo hasta el/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Actualizar Pago/ })).toBeInTheDocument();
  });
});
