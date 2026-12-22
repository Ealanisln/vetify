/**
 * Single source of truth for "does this clinic have access right now?".
 *
 * Pure and dependency-free on purpose: the server guards (auth.ts, server
 * actions, /api/trial/check-access) and the client hook (useSubscription)
 * all call it, so they cannot drift apart again.
 */

export const PAYMENT_GRACE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;
const PAYMENT_GRACE_MS = PAYMENT_GRACE_DAYS * DAY_MS;

type DateLike = Date | string | null | undefined;

export interface SubscriptionAccessTenant {
  subscriptionStatus: string;
  isTrialPeriod: boolean;
  trialEndsAt: DateLike;
  subscriptionEndsAt?: DateLike;
  tenantSubscription?: { currentPeriodStart?: DateLike } | null;
}

export interface PastDueGrace {
  /** When the failed charge was due */
  startedAt: Date;
  /** Last instant with access */
  endsAt: Date;
  isActive: boolean;
}

function toValidDate(value: DateLike): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Grace period after a failed payment (PAST_DUE only).
 *
 * The 7 days count from the start of the unpaid billing period
 * (TenantSubscription.currentPeriodStart), which is the moment the failed
 * charge was due. Tenant.subscriptionEndsAt cannot be the anchor: Stripe
 * rolls the period forward when it creates the renewal invoice, about an
 * hour before it tries to charge, and that `active` event stores the NEW
 * period end. By the time the status becomes PAST_DUE the field is a whole
 * period ahead, so "7 days after it" would mean 37 days of access on a
 * monthly plan and 372 on a yearly one. The PAST_DUE webhook branch leaves
 * currentPeriodStart untouched, so the grace cannot renew while the
 * subscription stays past due.
 *
 * subscriptionEndsAt is only a fallback for a tenant without a subscription
 * record, and only when it is already in the past (the rollover event never
 * arrived, so it still holds the date the charge was due).
 *
 * No usable date means no grace. Granting it without a start date would be
 * access with no end, and denying is exactly what happened before the grace
 * existed.
 */
export function getPastDueGrace(
  tenant: SubscriptionAccessTenant,
  now: Date = new Date()
): PastDueGrace | null {
  if (tenant.subscriptionStatus !== 'PAST_DUE') return null;

  const startedAt =
    toValidDate(tenant.tenantSubscription?.currentPeriodStart) ??
    toValidDate(tenant.subscriptionEndsAt);

  if (!startedAt || startedAt.getTime() > now.getTime()) return null;

  const endsAt = new Date(startedAt.getTime() + PAYMENT_GRACE_MS);
  return { startedAt, endsAt, isActive: now.getTime() <= endsAt.getTime() };
}

/**
 * A paid ACTIVE subscription whose period ended more than 7 days ago. The
 * status is stale (a webhook was lost), so access is cut.
 */
export function isPaidSubscriptionStale(
  tenant: SubscriptionAccessTenant,
  now: Date = new Date()
): boolean {
  if (tenant.subscriptionStatus !== 'ACTIVE' || tenant.isTrialPeriod) return false;
  const endsAt = toValidDate(tenant.subscriptionEndsAt);
  if (!endsAt) return false;
  return endsAt.getTime() + PAYMENT_GRACE_MS < now.getTime();
}

/**
 * Access that comes from a paid subscription: ACTIVE and not stale, or
 * PAST_DUE inside the grace period. Trials are not included.
 */
export function hasPaidSubscriptionAccess(
  tenant: SubscriptionAccessTenant,
  now: Date = new Date()
): boolean {
  if (tenant.subscriptionStatus === 'ACTIVE' && !tenant.isTrialPeriod) {
    return !isPaidSubscriptionStale(tenant, now);
  }
  return getPastDueGrace(tenant, now)?.isActive === true;
}

/**
 * Full access rule: paid subscription (including payment grace), a
 * Stripe-managed trial, or a Vetify trial that has not ended.
 * UNPAID, CANCELED and expired trials get no grace.
 */
export function hasSubscriptionAccess(
  tenant: SubscriptionAccessTenant,
  now: Date = new Date()
): boolean {
  if (hasPaidSubscriptionAccess(tenant, now)) return true;

  if (tenant.subscriptionStatus !== 'TRIALING') return false;

  // Stripe-managed trial (e.g. a free period on a paid plan): the
  // subscription exists and subscriptionEndsAt holds the trial end.
  const stripeTrialEnd = toValidDate(tenant.subscriptionEndsAt);
  if (stripeTrialEnd && stripeTrialEnd.getTime() > now.getTime()) return true;

  // Vetify built-in trial, tracked by trialEndsAt.
  const trialEnd = tenant.isTrialPeriod ? toValidDate(tenant.trialEndsAt) : null;
  return trialEnd !== null && trialEnd.getTime() > now.getTime();
}
