/**
 * Free trial rules when a Checkout session is created.
 *
 * Every signup already gets a local trial (and a TenantSubscription row), so
 * Checkout must not hand out a second one: neither the default 30 Stripe trial
 * days nor a FREE_TRIAL promotion. `trialEndsAt` is cleared when the clinic
 * pays, so it cannot be the only signal.
 */

import type { Tenant } from '@prisma/client';

jest.mock('stripe', () => {
  return jest.fn().mockImplementation(() => ({
    customers: {
      retrieve: jest.fn().mockResolvedValue({ id: 'cus_1', deleted: false }),
    },
    subscriptions: { list: jest.fn(), cancel: jest.fn() },
    checkout: {
      sessions: {
        create: jest.fn().mockResolvedValue({ id: 'cs_1', url: 'https://checkout.stripe.com/test' }),
      },
    },
  }));
});

jest.mock('@/lib/prisma', () => ({
  prisma: {
    tenant: { findUnique: jest.fn(), update: jest.fn() },
    tenantSubscription: { findUnique: jest.fn() },
  },
}));

jest.mock('@/lib/pricing-config', () => ({
  isLaunchPromotionActive: jest.fn().mockReturnValue(false),
  isStripeInLiveMode: jest.fn().mockReturnValue(false),
  PRICING_CONFIG: { LAUNCH_PROMOTION: { couponCode: 'LAUNCH25' } },
}));

jest.mock('@/lib/promotions/queries', () => ({
  getActivePromotion: jest.fn(),
  checkPromotionAvailability: jest.fn(),
}));

jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

import Stripe from 'stripe';
import { prisma } from '@/lib/prisma';
import { getActivePromotion, checkPromotionAvailability } from '@/lib/promotions/queries';
import { createCheckoutSession, createCheckoutSessionForAPI } from '@/lib/payments/stripe';

const stripeInstance = (Stripe as unknown as jest.Mock).mock.results[0].value;
const createSession = stripeInstance.checkout.sessions.create as jest.Mock;
const findSubscriptionRow = prisma.tenantSubscription.findUnique as jest.Mock;
const activePromotion = getActivePromotion as jest.Mock;
const promotionAvailability = checkPromotionAvailability as jest.Mock;

const DAY_MS = 24 * 60 * 60 * 1000;

const FREE_TRIAL_PROMO = {
  id: 'promo-1',
  code: 'SEIS_MESES',
  promotionType: 'FREE_TRIAL',
  trialDays: 180,
  applicablePlans: [],
  stripeCouponId: null,
};

const DISCOUNT_PROMO = {
  id: 'promo-2',
  code: 'DESCUENTO25',
  promotionType: 'DISCOUNT',
  trialDays: null,
  applicablePlans: [],
  stripeCouponId: 'coupon_25',
};

const makeTenant = (overrides: Record<string, unknown> = {}): Tenant =>
  ({
    id: 'tenant-1',
    name: 'Clínica de Prueba',
    stripeCustomerId: 'cus_1',
    stripeSubscriptionId: null,
    subscriptionStatus: 'TRIALING',
    isTrialPeriod: true,
    trialEndsAt: null,
    billingCurrency: 'MXN',
    ...overrides,
  }) as unknown as Tenant;

// Clinic that paid, cancelled and comes back: payment cleared trialEndsAt
const returningClinic = () =>
  makeTenant({
    stripeSubscriptionId: 'sub_old',
    subscriptionStatus: 'CANCELED',
    isTrialPeriod: false,
    trialEndsAt: null,
  });

// Clinic paying for a plan today that opens Checkout to change it
const payingClinic = () =>
  makeTenant({
    stripeSubscriptionId: 'sub_current',
    subscriptionStatus: 'ACTIVE',
    isTrialPeriod: false,
    trialEndsAt: null,
  });

const clinicWithExpiredTrial = () =>
  makeTenant({ trialEndsAt: new Date(Date.now() - 3 * DAY_MS) });

const clinicInsideTrial = (daysLeft: number) =>
  makeTenant({ trialEndsAt: new Date(Date.now() + daysLeft * DAY_MS) });

async function checkoutConfig(tenant: Tenant, extra: Record<string, unknown> = {}) {
  await createCheckoutSessionForAPI({
    tenant,
    priceId: 'price_test',
    userId: 'user-1',
    planKey: 'PROFESIONAL',
    ...extra,
  });
  return createSession.mock.calls[0][0];
}

describe('Checkout trial rules', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    activePromotion.mockResolvedValue(null);
    promotionAvailability.mockResolvedValue({ available: true });
    // Every signup creates this row
    findSubscriptionRow.mockResolvedValue({ id: 'ts-1' });
  });

  describe('without a promotion', () => {
    it('gives no Stripe trial to a clinic that paid before and re-subscribes', async () => {
      const config = await checkoutConfig(returningClinic());

      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
      expect(config.subscription_data.metadata.hadLocalTrial).toBe('true');
    });

    it('gives no Stripe trial to a paying clinic that changes plan', async () => {
      const config = await checkoutConfig(payingClinic());

      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
    });

    it('gives no Stripe trial when only the TenantSubscription row shows the clinic had a trial', async () => {
      // trialEndsAt cleared and no Stripe subscription stored
      const config = await checkoutConfig(makeTenant({ subscriptionStatus: 'CANCELED' }));

      expect(findSubscriptionRow).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tenantId: 'tenant-1' } })
      );
      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
      expect(config.subscription_data.metadata.hadLocalTrial).toBe('true');
    });

    it('gives no Stripe trial after the local trial expired', async () => {
      const config = await checkoutConfig(clinicWithExpiredTrial());

      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
    });

    it('keeps charging right away a clinic that pays early inside its local trial', async () => {
      // Same as before this change: no Stripe trial, card charged at Checkout
      const config = await checkoutConfig(clinicInsideTrial(12));

      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
      expect(config.allow_promotion_codes).toBe(true);
    });

    it('still gives 30 days to a tenant that never had a trial of any kind', async () => {
      findSubscriptionRow.mockResolvedValue(null);

      const config = await checkoutConfig(makeTenant({ isTrialPeriod: false }));

      expect(config.subscription_data.trial_period_days).toBe(30);
      expect(config.subscription_data.metadata.hadLocalTrial).toBe('false');
    });
  });

  describe('with an active FREE_TRIAL promotion', () => {
    beforeEach(() => {
      activePromotion.mockResolvedValue(FREE_TRIAL_PROMO);
    });

    it.each([
      ['a clinic that paid before and re-subscribes', returningClinic],
      ['a paying clinic that changes plan', payingClinic],
      ['a clinic whose local trial expired', clinicWithExpiredTrial],
    ])('does not give the promotion again to %s', async (_label, buildTenant) => {
      const config = await checkoutConfig(buildTenant());

      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
      expect(config.subscription_data.metadata).not.toHaveProperty('promotionId');
      expect(config.subscription_data.metadata).not.toHaveProperty('promotionCode');
      // Falls back to the no-promotion checkout: manual codes are allowed
      expect(config.allow_promotion_codes).toBe(true);
    });

    it('lets a referral coupon apply when the promotion is not given', async () => {
      const config = await checkoutConfig(returningClinic(), {
        referralStripeCouponId: 'coupon_referral',
      });

      expect(config.discounts).toEqual([{ coupon: 'coupon_referral' }]);
      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
    });

    it('carries over only the days left when the clinic pays early inside its trial', async () => {
      // Before: a fresh 180 days from Checkout on top of the trial already used
      const config = await checkoutConfig(clinicInsideTrial(12.3));

      expect(config.subscription_data.trial_period_days).toBe(13);
      expect(config.subscription_data.metadata.promotionId).toBe('promo-1');
      expect(config.subscription_data.metadata.promotionCode).toBe('SEIS_MESES');
      expect(config).not.toHaveProperty('allow_promotion_codes');
    });

    it('carries over at least one day (Stripe minimum) when the trial ends in hours', async () => {
      const config = await checkoutConfig(clinicInsideTrial(0.2));

      expect(config.subscription_data.trial_period_days).toBe(1);
    });

    it('does not carry over days of a trial the clinic cancelled', async () => {
      const config = await checkoutConfig(
        makeTenant({
          stripeSubscriptionId: 'sub_old',
          subscriptionStatus: 'CANCELED',
          trialEndsAt: new Date(Date.now() + 20 * DAY_MS),
        })
      );

      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
    });

    it('still gives the full promotion to a tenant that never had a trial', async () => {
      findSubscriptionRow.mockResolvedValue(null);

      const config = await checkoutConfig(makeTenant({ isTrialPeriod: false }));

      expect(config.subscription_data.trial_period_days).toBe(180);
      expect(config.subscription_data.metadata.promotionId).toBe('promo-1');
    });

    it('applies the same rule in the server-action checkout', async () => {
      await expect(
        createCheckoutSession({
          tenant: returningClinic(),
          priceId: 'price_test',
          userId: 'user-1',
          planKey: 'PROFESIONAL',
        })
      ).rejects.toThrow('REDIRECT:https://checkout.stripe.com/test');

      const config = createSession.mock.calls[0][0];
      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
      expect(config.subscription_data.metadata).not.toHaveProperty('promotionId');
      expect(config.allow_promotion_codes).toBe(true);
    });
  });

  describe('with an active DISCOUNT promotion', () => {
    beforeEach(() => {
      activePromotion.mockResolvedValue(DISCOUNT_PROMO);
    });

    it.each([
      ['a clinic that re-subscribes', returningClinic],
      ['a paying clinic that changes plan', payingClinic],
      ['a clinic inside its local trial', () => clinicInsideTrial(12)],
    ])('keeps applying the discount to %s', async (_label, buildTenant) => {
      const config = await checkoutConfig(buildTenant());

      expect(config.discounts).toEqual([{ coupon: 'coupon_25' }]);
      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
    });

    it('applies the discount in the server-action checkout without a second trial', async () => {
      await expect(
        createCheckoutSession({
          tenant: returningClinic(),
          priceId: 'price_test',
          userId: 'user-1',
          planKey: 'PROFESIONAL',
        })
      ).rejects.toThrow('REDIRECT:https://checkout.stripe.com/test');

      const config = createSession.mock.calls[0][0];
      expect(config.discounts).toEqual([{ coupon: 'coupon_25' }]);
      expect(config.subscription_data).not.toHaveProperty('trial_period_days');
    });
  });
});
