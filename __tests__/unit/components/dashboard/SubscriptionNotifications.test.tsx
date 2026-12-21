/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Tenant } from '@prisma/client';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: jest.fn() }),
}));

const mockRedirectToCustomerPortal = jest.fn();
jest.mock('@/lib/payments/actions', () => ({
  redirectToCustomerPortal: () => mockRedirectToCustomerPortal(),
}));

import { SubscriptionNotifications } from '@/components/dashboard/SubscriptionNotifications';
import { getNotificationDismissalKey, setWithExpiry } from '@/lib/storage/expiring-storage';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-21T18:00:00.000Z');

const createTenant = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'tenant_123',
    name: 'Test Clinic',
    slug: 'test-clinic',
    countryCode: 'MX',
    planType: 'PROFESIONAL',
    planName: 'Plan Profesional',
    subscriptionStatus: 'ACTIVE',
    isTrialPeriod: false,
    trialEndsAt: null,
    subscriptionEndsAt: new Date(NOW.getTime() + 30 * DAY),
    stripeCustomerId: 'cus_123',
    stripeSubscriptionId: 'sub_123',
    status: 'ACTIVE',
    ...overrides,
  }) as unknown as Tenant;

// Failed renewal: Stripe already rolled the period, so subscriptionEndsAt is
// a month ahead and the unpaid period started when the charge was due.
const pastDueTenant = (periodStart: Date, overrides: Record<string, unknown> = {}) =>
  createTenant({
    subscriptionStatus: 'PAST_DUE',
    subscriptionEndsAt: new Date(periodStart.getTime() + 30 * DAY),
    tenantSubscription: { currentPeriodStart: periodStart, cancelAtPeriodEnd: false },
    ...overrides,
  });

describe('SubscriptionNotifications', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now: NOW, doNotFake: ['setTimeout', 'setInterval', 'queueMicrotask', 'nextTick'] });
    localStorage.clear();
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    window.location.hash = '';
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('payment grace period', () => {
    // Charge was due 2026-12-18 03:00 UTC, so access ends 2026-12-25 03:00 UTC,
    // which is still December 24 (21:00) in Mexico City.
    const periodStart = new Date('2026-12-18T03:00:00.000Z');

    it('says the payment failed and when access ends, in the clinic time zone', () => {
      render(<SubscriptionNotifications tenant={pastDueTenant(periodStart)} />);

      expect(screen.getByText('No pudimos cobrar tu suscripción')).toBeInTheDocument();
      expect(screen.getByText(/24 de diciembre de 2026/)).toBeInTheDocument();
      expect(screen.queryByText(/25 de diciembre/)).not.toBeInTheDocument();
    });

    it('uses the time zone of the clinic country', () => {
      // Buenos Aires is UTC-3: 2026-12-25 03:00 UTC is already December 25 there
      render(<SubscriptionNotifications tenant={pastDueTenant(periodStart, { countryCode: 'AR' })} />);

      expect(screen.getByText(/25 de diciembre de 2026/)).toBeInTheDocument();
    });

    it('opens the Stripe portal to update the payment method', async () => {
      mockRedirectToCustomerPortal.mockResolvedValue('#stripe-portal');
      render(<SubscriptionNotifications tenant={pastDueTenant(periodStart)} />);

      fireEvent.click(screen.getByRole('button', { name: /Actualizar método de pago/ }));

      await waitFor(() => expect(window.location.hash).toBe('#stripe-portal'));
      expect(mockRedirectToCustomerPortal).toHaveBeenCalledTimes(1);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('falls back to the subscription settings when the portal cannot be opened', async () => {
      jest.spyOn(console, 'error').mockImplementation();
      mockRedirectToCustomerPortal.mockRejectedValue(new Error('portal down'));
      render(<SubscriptionNotifications tenant={pastDueTenant(periodStart)} />);

      fireEvent.click(screen.getByRole('button', { name: /Actualizar método de pago/ }));

      await waitFor(() =>
        expect(mockPush).toHaveBeenCalledWith('/dashboard/settings?tab=subscription')
      );
    });

    it('cannot be dismissed', () => {
      setWithExpiry(getNotificationDismissalKey('tenant_123', 'subscription'), true, DAY);

      render(<SubscriptionNotifications tenant={pastDueTenant(periodStart)} />);

      expect(screen.getByText('No pudimos cobrar tu suscripción')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Cerrar notificación' })).not.toBeInTheDocument();
    });

    it('shows the suspended notice, without a deadline, once the 7 days are over', () => {
      const longAgo = new Date(NOW.getTime() - 8 * DAY);

      render(<SubscriptionNotifications tenant={pastDueTenant(longAgo)} />);

      expect(screen.queryByText('No pudimos cobrar tu suscripción')).not.toBeInTheDocument();
      expect(screen.getByText(/Pago Vencido/)).toBeInTheDocument();
    });
  });

  describe('expired trial', () => {
    const expiredTrial = () =>
      createTenant({
        subscriptionStatus: 'TRIALING',
        isTrialPeriod: true,
        trialEndsAt: new Date(NOW.getTime() - 3 * DAY),
        subscriptionEndsAt: null,
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        // Signup stores PROFESIONAL by default: it is not a plan the clinic chose
        planType: 'PROFESIONAL',
        planName: null,
      });

    it('sends "Suscribirse Ahora" to /precios, where every plan can be chosen', () => {
      render(<SubscriptionNotifications tenant={expiredTrial()} />);

      fireEvent.click(screen.getByRole('button', { name: /Suscribirse Ahora/ }));

      expect(mockPush).toHaveBeenCalledWith('/precios');
    });

    it('does not open a checkout for the default plan', () => {
      render(<SubscriptionNotifications tenant={expiredTrial()} />);

      fireEvent.click(screen.getByRole('button', { name: /Suscribirse Ahora/ }));

      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
