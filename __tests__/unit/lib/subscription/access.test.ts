import {
  PAYMENT_GRACE_DAYS,
  getPastDueGrace,
  hasPaidSubscriptionAccess,
  hasSubscriptionAccess,
} from '@/lib/subscription/access';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-21T18:00:00.000Z');
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY);

const pastDueTenant = (overrides = {}) => ({
  subscriptionStatus: 'PAST_DUE',
  isTrialPeriod: false,
  trialEndsAt: null,
  // What the webhook leaves behind after a failed renewal: Stripe already
  // rolled the period forward, so the tenant-level end date is a month ahead.
  subscriptionEndsAt: daysFromNow(28),
  tenantSubscription: {
    currentPeriodStart: daysFromNow(-2),
    currentPeriodEnd: daysFromNow(28),
  },
  ...overrides,
});

describe('subscription access rule', () => {
  it('uses a 7-day grace period', () => {
    expect(PAYMENT_GRACE_DAYS).toBe(7);
  });

  describe('getPastDueGrace', () => {
    it('starts the grace when the unpaid period started, not at the rolled-forward end date', () => {
      const grace = getPastDueGrace(pastDueTenant(), NOW);

      expect(grace).not.toBeNull();
      expect(grace!.startedAt.toISOString()).toBe(daysFromNow(-2).toISOString());
      expect(grace!.endsAt.toISOString()).toBe(daysFromNow(5).toISOString());
      expect(grace!.isActive).toBe(true);
    });

    it('never grants more than 7 days after the failed renewal', () => {
      const tenant = pastDueTenant({
        tenantSubscription: { currentPeriodStart: daysFromNow(-8) },
      });

      const grace = getPastDueGrace(tenant, NOW);

      expect(grace!.isActive).toBe(false);
      expect(grace!.endsAt.toISOString()).toBe(daysFromNow(-1).toISOString());
    });

    it('is still active at the exact end of the 7th day and over right after', () => {
      const tenant = pastDueTenant({
        tenantSubscription: { currentPeriodStart: daysFromNow(-7) },
      });

      expect(getPastDueGrace(tenant, NOW)!.isActive).toBe(true);
      expect(getPastDueGrace(tenant, new Date(NOW.getTime() + 1))!.isActive).toBe(false);
    });

    it('accepts ISO strings (tenant serialized for client components)', () => {
      const tenant = pastDueTenant({
        subscriptionEndsAt: daysFromNow(28).toISOString(),
        tenantSubscription: { currentPeriodStart: daysFromNow(-2).toISOString() },
      });

      const grace = getPastDueGrace(tenant, NOW);

      expect(grace!.isActive).toBe(true);
      expect(grace!.endsAt.toISOString()).toBe(daysFromNow(5).toISOString());
    });

    it('falls back to subscriptionEndsAt when there is no subscription record and that date already passed', () => {
      const tenant = pastDueTenant({
        subscriptionEndsAt: daysFromNow(-3),
        tenantSubscription: null,
      });

      const grace = getPastDueGrace(tenant, NOW);

      expect(grace!.startedAt.toISOString()).toBe(daysFromNow(-3).toISOString());
      expect(grace!.isActive).toBe(true);
    });

    it('gives no grace when the only date available is in the future', () => {
      const tenant = pastDueTenant({
        subscriptionEndsAt: daysFromNow(28),
        tenantSubscription: null,
      });

      expect(getPastDueGrace(tenant, NOW)).toBeNull();
    });

    it('gives no grace when no date is available at all', () => {
      const tenant = pastDueTenant({ subscriptionEndsAt: null, tenantSubscription: null });

      expect(getPastDueGrace(tenant, NOW)).toBeNull();
    });

    it('gives no grace when the stored date is not a valid date', () => {
      const tenant = pastDueTenant({
        subscriptionEndsAt: 'not-a-date',
        tenantSubscription: { currentPeriodStart: 'not-a-date' },
      });

      expect(getPastDueGrace(tenant, NOW)).toBeNull();
    });

    it.each(['ACTIVE', 'TRIALING', 'UNPAID', 'CANCELED', 'INCOMPLETE', 'INACTIVE'])(
      'returns null for %s',
      (subscriptionStatus) => {
        expect(getPastDueGrace(pastDueTenant({ subscriptionStatus }), NOW)).toBeNull();
      }
    );
  });

  describe('hasPaidSubscriptionAccess', () => {
    it('is true for PAST_DUE inside the grace period', () => {
      expect(hasPaidSubscriptionAccess(pastDueTenant(), NOW)).toBe(true);
    });

    it('is false for PAST_DUE once the grace period is over', () => {
      const tenant = pastDueTenant({
        tenantSubscription: { currentPeriodStart: daysFromNow(-8) },
      });

      expect(hasPaidSubscriptionAccess(tenant, NOW)).toBe(false);
    });

    it('is true for an ACTIVE paid subscription', () => {
      const tenant = pastDueTenant({ subscriptionStatus: 'ACTIVE' });

      expect(hasPaidSubscriptionAccess(tenant, NOW)).toBe(true);
    });

    it('keeps the existing 7-day margin for a stale ACTIVE status', () => {
      const within = pastDueTenant({ subscriptionStatus: 'ACTIVE', subscriptionEndsAt: daysFromNow(-7) });
      const beyond = pastDueTenant({ subscriptionStatus: 'ACTIVE', subscriptionEndsAt: daysFromNow(-8) });

      expect(hasPaidSubscriptionAccess(within, NOW)).toBe(true);
      expect(hasPaidSubscriptionAccess(beyond, NOW)).toBe(false);
    });

    it('is false for a trial, which is not a paid subscription', () => {
      const tenant = {
        subscriptionStatus: 'TRIALING',
        isTrialPeriod: true,
        trialEndsAt: daysFromNow(10),
        subscriptionEndsAt: null,
      };

      expect(hasPaidSubscriptionAccess(tenant, NOW)).toBe(false);
    });
  });

  describe('hasSubscriptionAccess', () => {
    it('grants access to PAST_DUE inside the grace period', () => {
      expect(hasSubscriptionAccess(pastDueTenant(), NOW)).toBe(true);
    });

    it('denies PAST_DUE after the grace period', () => {
      const tenant = pastDueTenant({
        tenantSubscription: { currentPeriodStart: daysFromNow(-8) },
      });

      expect(hasSubscriptionAccess(tenant, NOW)).toBe(false);
    });

    it.each(['UNPAID', 'CANCELED'])('gives %s no grace even with a recent period start', (subscriptionStatus) => {
      expect(hasSubscriptionAccess(pastDueTenant({ subscriptionStatus }), NOW)).toBe(false);
    });

    it('gives an expired trial no grace', () => {
      const tenant = {
        subscriptionStatus: 'TRIALING',
        isTrialPeriod: true,
        trialEndsAt: daysFromNow(-1),
        subscriptionEndsAt: null,
        tenantSubscription: { currentPeriodStart: daysFromNow(-1) },
      };

      expect(hasSubscriptionAccess(tenant, NOW)).toBe(false);
    });

    it('grants access during a valid Vetify trial', () => {
      const tenant = {
        subscriptionStatus: 'TRIALING',
        isTrialPeriod: true,
        trialEndsAt: daysFromNow(10),
        subscriptionEndsAt: null,
      };

      expect(hasSubscriptionAccess(tenant, NOW)).toBe(true);
    });

    it('grants access during a Stripe-managed trial', () => {
      const tenant = {
        subscriptionStatus: 'TRIALING',
        isTrialPeriod: false,
        trialEndsAt: null,
        subscriptionEndsAt: daysFromNow(10),
      };

      expect(hasSubscriptionAccess(tenant, NOW)).toBe(true);
    });
  });
});
