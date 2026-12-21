/**
 * handleSubscriptionChange must only let the clinic's CURRENT subscription
 * change its state. A clinic that changes plan through Checkout has two
 * subscriptions for a while (old and new), and Stripe does not guarantee the
 * order of their events.
 */

jest.mock('@/lib/prisma', () => {
  const tx = {
    tenant: { update: jest.fn() },
    tenantSubscription: {
      upsert: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };
  return {
    prisma: {
      tenant: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      plan: { findUnique: jest.fn() },
      $transaction: jest.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      __tx: tx,
    },
  };
});

jest.mock('stripe', () => {
  return jest.fn().mockImplementation(() => ({
    products: { retrieve: jest.fn().mockResolvedValue({ id: 'prod_TGDXKD2ksDenYm' }) },
    subscriptions: { list: jest.fn(), retrieve: jest.fn() },
  }));
});

jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
}));

jest.mock('@/lib/pricing-config', () => ({
  isLaunchPromotionActive: jest.fn().mockReturnValue(false),
  PRICING_CONFIG: {},
  isStripeInLiveMode: jest.fn().mockReturnValue(false),
}));

jest.mock('@/lib/promotions/queries', () => ({
  getActivePromotion: jest.fn(),
  checkPromotionAvailability: jest.fn(),
}));

import Stripe from 'stripe';
import { prisma } from '@/lib/prisma';
import { handleSubscriptionChange } from '@/lib/payments/stripe';

const stripeInstance = (Stripe as unknown as jest.Mock).mock.results[0].value as {
  subscriptions: { list: jest.Mock; retrieve: jest.Mock };
};
const findTenant = prisma.tenant.findUnique as jest.Mock;
const findPlan = prisma.plan.findUnique as jest.Mock;
const txMock = (prisma as unknown as {
  __tx: {
    tenant: { update: jest.Mock };
    tenantSubscription: { upsert: jest.Mock; findUnique: jest.Mock; update: jest.Mock };
  };
}).__tx;

const DAY = 86400;
const NOW = Math.floor(Date.now() / 1000);

const makeTenant = (stripeSubscriptionId: string | null, overrides = {}) => ({
  id: 'tenant-1',
  stripeCustomerId: 'cus_1',
  stripeSubscriptionId,
  subscriptionStatus: 'ACTIVE',
  canceledAt: null,
  dataRetentionEndsAt: null,
  retentionWarningSentAt: null,
  ...overrides,
});

const makeSubscription = (id: string, status: string, created = NOW) =>
  ({
    id,
    customer: 'cus_1',
    status,
    created,
    trial_end: null,
    current_period_start: NOW - DAY,
    current_period_end: NOW + 30 * DAY,
    cancel_at_period_end: false,
    // BASICO test product: resolves through the real plan mapping
    items: { data: [{ plan: { product: 'prod_TGDXKD2ksDenYm' } }] },
  }) as never;

const tenantUpdate = () => txMock.tenant.update.mock.calls[0]?.[0]?.data;

describe('handleSubscriptionChange: only the current subscription changes the clinic', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation();
    findPlan.mockResolvedValue({ id: 'plan-basico', key: 'BASICO', name: 'Plan Básico' });
    stripeInstance.subscriptions.list.mockResolvedValue({ data: [] });
    stripeInstance.subscriptions.retrieve.mockRejectedValue(new Error('unexpected retrieve'));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('event from a subscription that is not the stored one', () => {
    it.each(['canceled', 'unpaid', 'past_due'])(
      'ignores the old subscription going %s after the new one is active',
      async (status) => {
        findTenant.mockResolvedValue(makeTenant('sub_new'));

        const handled = await handleSubscriptionChange(makeSubscription('sub_old', status));

        // Handled (true): the webhook must not report a failure or retry it
        expect(handled).toBe(true);
        expect(txMock.tenant.update).not.toHaveBeenCalled();
        expect(txMock.tenantSubscription.update).not.toHaveBeenCalled();
      }
    );

    it('adopts a genuinely new subscription that replaces the stored one', async () => {
      findTenant.mockResolvedValue(makeTenant('sub_old'));
      stripeInstance.subscriptions.retrieve.mockResolvedValue(
        makeSubscription('sub_old', 'active', NOW - 40 * DAY)
      );

      const handled = await handleSubscriptionChange(makeSubscription('sub_new', 'active', NOW));

      expect(handled).toBe(true);
      expect(stripeInstance.subscriptions.retrieve).toHaveBeenCalledWith('sub_old');
      expect(tenantUpdate().stripeSubscriptionId).toBe('sub_new');
      expect(tenantUpdate().subscriptionStatus).toBe('ACTIVE');
    });

    it('adopts a new subscription when the stored one is already canceled in Stripe', async () => {
      findTenant.mockResolvedValue(makeTenant('sub_old', { subscriptionStatus: 'CANCELED' }));
      stripeInstance.subscriptions.retrieve.mockResolvedValue(
        makeSubscription('sub_old', 'canceled', NOW - 40 * DAY)
      );

      await handleSubscriptionChange(makeSubscription('sub_new', 'trialing', NOW));

      expect(tenantUpdate().stripeSubscriptionId).toBe('sub_new');
      expect(tenantUpdate().subscriptionStatus).toBe('TRIALING');
    });

    it('adopts a new subscription when the stored one no longer exists in Stripe', async () => {
      findTenant.mockResolvedValue(makeTenant('sub_gone'));
      stripeInstance.subscriptions.retrieve.mockRejectedValue(
        Object.assign(new Error('No such subscription'), { code: 'resource_missing' })
      );

      await handleSubscriptionChange(makeSubscription('sub_new', 'active', NOW));

      expect(tenantUpdate().stripeSubscriptionId).toBe('sub_new');
    });

    it('ignores a late "active" event from the old subscription (events out of order)', async () => {
      // The clinic is already on sub_new; a delayed snapshot of sub_old shows up
      findTenant.mockResolvedValue(makeTenant('sub_new'));
      stripeInstance.subscriptions.retrieve.mockResolvedValue(
        makeSubscription('sub_new', 'active', NOW)
      );

      const handled = await handleSubscriptionChange(
        makeSubscription('sub_old', 'active', NOW - 40 * DAY)
      );

      expect(handled).toBe(true);
      expect(txMock.tenant.update).not.toHaveBeenCalled();
      expect(txMock.tenantSubscription.upsert).not.toHaveBeenCalled();
    });

    it('fails (so Stripe retries) when the stored subscription cannot be checked', async () => {
      findTenant.mockResolvedValue(makeTenant('sub_old'));
      stripeInstance.subscriptions.retrieve.mockRejectedValue(new Error('Stripe is down'));
      jest.spyOn(console, 'error').mockImplementation();

      await expect(
        handleSubscriptionChange(makeSubscription('sub_new', 'active', NOW))
      ).rejects.toThrow('Stripe is down');
      expect(txMock.tenant.update).not.toHaveBeenCalled();
    });
  });

  describe('event from the stored subscription', () => {
    it('still cancels the clinic and starts the retention clock on its own cancel event', async () => {
      findTenant.mockResolvedValue(makeTenant('sub_current'));
      stripeInstance.subscriptions.list.mockResolvedValue({
        data: [makeSubscription('sub_current', 'canceled')],
      });
      txMock.tenantSubscription.findUnique.mockResolvedValue({ tenantId: 'tenant-1' });

      const handled = await handleSubscriptionChange(makeSubscription('sub_current', 'canceled'));

      expect(handled).toBe(true);
      const data = tenantUpdate();
      expect(data.subscriptionStatus).toBe('CANCELED');
      expect(data.canceledAt).toBeInstanceOf(Date);
      const days = Math.round(
        ((data.dataRetentionEndsAt as Date).getTime() - (data.canceledAt as Date).getTime()) /
          (1000 * DAY)
      );
      expect(days).toBe(90);
      expect(txMock.tenantSubscription.update.mock.calls[0][0].data.status).toBe('CANCELED');
    });

    it('moves to the new subscription when its cancel event arrives before the new one was synced', async () => {
      // Stored is still sub_old, but the clinic already paid for sub_new
      findTenant.mockResolvedValue(makeTenant('sub_old'));
      stripeInstance.subscriptions.list.mockResolvedValue({
        data: [
          makeSubscription('sub_old', 'canceled', NOW - 40 * DAY),
          makeSubscription('sub_new', 'active', NOW),
        ],
      });

      const handled = await handleSubscriptionChange(
        makeSubscription('sub_old', 'canceled', NOW - 40 * DAY)
      );

      expect(handled).toBe(true);
      expect(stripeInstance.subscriptions.list).toHaveBeenCalledWith({
        customer: 'cus_1',
        status: 'all',
        limit: 100,
      });
      expect(txMock.tenant.update).toHaveBeenCalledTimes(1);
      const data = tenantUpdate();
      expect(data.stripeSubscriptionId).toBe('sub_new');
      expect(data.subscriptionStatus).toBe('ACTIVE');
      // Never marked as canceled, so no retention clock was started
      expect(data.canceledAt).toBeNull();
      expect(data.dataRetentionEndsAt).toBeNull();
    });

    it('picks the newest live subscription as the replacement', async () => {
      findTenant.mockResolvedValue(makeTenant('sub_old'));
      stripeInstance.subscriptions.list.mockResolvedValue({
        data: [
          makeSubscription('sub_mid', 'trialing', NOW - 10 * DAY),
          makeSubscription('sub_newest', 'active', NOW),
          makeSubscription('sub_dead', 'canceled', NOW + DAY),
        ],
      });

      await handleSubscriptionChange(makeSubscription('sub_old', 'canceled', NOW - 40 * DAY));

      expect(tenantUpdate().stripeSubscriptionId).toBe('sub_newest');
    });
  });

  describe('clinic with no stored subscription', () => {
    it('adopts its first subscription without asking Stripe about a previous one', async () => {
      findTenant.mockResolvedValue(makeTenant(null, { subscriptionStatus: 'TRIALING' }));

      const handled = await handleSubscriptionChange(makeSubscription('sub_first', 'active'));

      expect(handled).toBe(true);
      expect(stripeInstance.subscriptions.retrieve).not.toHaveBeenCalled();
      expect(tenantUpdate().stripeSubscriptionId).toBe('sub_first');
    });

    it.each(['canceled', 'unpaid', 'past_due'])(
      'does not downgrade a clinic on its local trial because an unknown subscription is %s',
      async (status) => {
        findTenant.mockResolvedValue(makeTenant(null, { subscriptionStatus: 'TRIALING' }));

        const handled = await handleSubscriptionChange(makeSubscription('sub_unknown', status));

        expect(handled).toBe(true);
        expect(txMock.tenant.update).not.toHaveBeenCalled();
      }
    );
  });
});
