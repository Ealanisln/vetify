/**
 * Why a clinic without access is sent to the subscription screen.
 *
 * Only describes the state for the redirect and the notice. It does NOT
 * decide access: that rule lives in ./access.ts and callers must check it
 * first.
 */

export type SubscriptionDenialReason = 'trial_expired' | 'subscription_expired';

export interface SubscriptionDenialTenant {
  subscriptionStatus: string;
  isTrialPeriod: boolean;
}

/**
 * A clinic still on its trial (TRIALING, or flagged isTrialPeriod) never paid,
 * so its trial ran out. Every other state without access (stale ACTIVE,
 * PAST_DUE past the grace period, CANCELED, UNPAID...) comes from a paid plan.
 */
export function getSubscriptionDenialReason(
  tenant: SubscriptionDenialTenant
): SubscriptionDenialReason {
  if (tenant.subscriptionStatus === 'TRIALING' || tenant.isTrialPeriod) {
    return 'trial_expired';
  }
  return 'subscription_expired';
}

export function getSubscriptionRequiredRedirect(tenant: SubscriptionDenialTenant): string {
  return `/dashboard/settings?tab=subscription&reason=${getSubscriptionDenialReason(tenant)}`;
}
