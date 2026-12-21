'use client';

import type { Tenant } from '@prisma/client';
import { getPastDueGrace, isPaidSubscriptionStale } from '../lib/subscription/access';

// The tenant coming from requireAuth/requirePermission includes the
// TenantSubscription relation; Prisma's base Tenant type does not.
export type TenantWithSubscriptionFlags = Tenant & {
  tenantSubscription?: {
    cancelAtPeriodEnd?: boolean;
    currentPeriodStart?: Date | string | null;
  } | null;
};

export function useSubscription(tenant: TenantWithSubscriptionFlags | null) {
  // Pure derivations from `tenant`, computed during render so the server render
  // and the first client paint already reflect the real status.
  const status = tenant?.subscriptionStatus;
  const isActive = status === 'ACTIVE';
  const isTrialing = status === 'TRIALING';
  const isPastDue = status === 'PAST_DUE';
  const isCanceled = status === 'CANCELED';
  const planName = tenant?.planName ?? null;

  // HOTFIX: Use trialEndsAt for trial periods, subscriptionEndsAt for paid subscriptions
  const subscriptionEndsAt: Date | null = !tenant
    ? null
    : tenant.isTrialPeriod && tenant.trialEndsAt
      ? tenant.trialEndsAt
      : tenant.subscriptionEndsAt;

  // Same rule the server guards use (subscription/access.ts): a paid ACTIVE
  // subscription is expired once its period ended more than 7 days ago.
  const isPaidSubscriptionExpired = tenant ? isPaidSubscriptionStale(tenant) : false;

  // After a failed payment (PAST_DUE) the clinic keeps access for 7 days.
  const paymentGrace = tenant ? getPastDueGrace(tenant) : null;
  const isInPaymentGrace = paymentGrace?.isActive === true;

  // Stripe keeps the subscription ACTIVE with cancel_at_period_end=true until
  // the period ends; surface that window so the UI can show it before the
  // status flips to CANCELED.
  const isCancelScheduled =
    tenant?.subscriptionStatus === 'ACTIVE' &&
    tenant?.tenantSubscription?.cancelAtPeriodEnd === true;

  return {
    isActive,
    isTrialing,
    isPastDue,
    isCanceled,
    isCancelScheduled,
    planName,
    subscriptionEndsAt,
    isPaidSubscriptionExpired,
    isInPaymentGrace,
    paymentGraceEndsAt: isInPaymentGrace && paymentGrace ? paymentGrace.endsAt : null,
    hasActiveSubscription: (isActive && !isPaidSubscriptionExpired) || isTrialing || isInPaymentGrace,
    needsPayment: isPastDue || isCanceled,
    isInTrial: isTrialing && tenant?.isTrialPeriod,
    subscriptionStatus: tenant?.subscriptionStatus || 'INACTIVE'
  };
} 