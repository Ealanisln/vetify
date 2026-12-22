/**
 * Why a clinic without access is sent to the subscription screen (#301).
 * An expired paid plan must not be reported as an expired trial.
 */
import { getSubscriptionDenialReason } from '@/lib/subscription/denial-reason';

const PAST = new Date('2026-11-01T00:00:00Z');

describe('getSubscriptionDenialReason', () => {
  it('reports an expired Vetify trial as trial_expired', () => {
    expect(
      getSubscriptionDenialReason({
        subscriptionStatus: 'TRIALING',
        isTrialPeriod: true,
        trialEndsAt: PAST,
      })
    ).toBe('trial_expired');
  });

  it('reports a stale ACTIVE paid plan as subscription_expired', () => {
    expect(
      getSubscriptionDenialReason({
        subscriptionStatus: 'ACTIVE',
        isTrialPeriod: false,
        trialEndsAt: null,
        subscriptionEndsAt: PAST,
      })
    ).toBe('subscription_expired');
  });

  it.each(['PAST_DUE', 'CANCELED', 'UNPAID', 'INCOMPLETE_EXPIRED', 'INACTIVE'])(
    'reports %s without trial as subscription_expired',
    (subscriptionStatus) => {
      expect(
        getSubscriptionDenialReason({
          subscriptionStatus,
          isTrialPeriod: false,
          trialEndsAt: null,
          subscriptionEndsAt: PAST,
        })
      ).toBe('subscription_expired');
    }
  );

  it('keeps trial_expired for a Stripe-managed trial that ended', () => {
    expect(
      getSubscriptionDenialReason({
        subscriptionStatus: 'TRIALING',
        isTrialPeriod: true,
        trialEndsAt: PAST,
        subscriptionEndsAt: PAST,
      })
    ).toBe('trial_expired');
  });
});
