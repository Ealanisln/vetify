import type Stripe from 'stripe';

/** Statuses in which a subscription grants access to the clinic. */
const LIVE_STATUSES: ReadonlyArray<Stripe.Subscription.Status> = ['active', 'trialing'];

/**
 * Statuses in which Stripe can still charge the customer. `past_due` is
 * included: its retries would bill the clinic on top of the plan it just paid.
 */
const BILLABLE_STATUSES: ReadonlyArray<Stripe.Subscription.Status> = [
  'active',
  'trialing',
  'past_due',
];

export function isLiveSubscriptionStatus(status: string): boolean {
  return (LIVE_STATUSES as ReadonlyArray<string>).includes(status);
}

/**
 * True when `other` was created before `current`, so `current` replaces it.
 *
 * Only older subscriptions are superseded: the event (or success URL) of an
 * earlier checkout can be processed after the clinic already paid a later
 * one, and it must not cancel the plan just paid.
 *
 * Tie (same `created` second): the lower id is the superseded one. Cancelling
 * neither would leave two live subscriptions charging the clinic, and
 * cancelling "the other" from each side could cancel both. An order that does
 * not depend on which one is being processed leaves exactly one alive.
 */
function isSupersededBy(other: Stripe.Subscription, current: Stripe.Subscription): boolean {
  if (other.created !== current.created) {
    return other.created < current.created;
  }
  return other.id < current.id;
}

/**
 * Cancel the older billable subscriptions of the customer once `current` is
 * confirmed live (paid, or in a Stripe trial). Newer ones are never touched:
 * processing the newer one is what cancels `current`.
 *
 * This is the only place a plan change through Checkout cancels anything, and
 * it runs after the payment: opening Checkout never touches the plan the
 * clinic already has. If `current` is not live (the payment did not complete)
 * nothing is cancelled.
 *
 * Takes the Stripe client as an argument so the webhook and the checkout
 * return handler share it. The idempotency key depends only on the pair
 * (current, superseded), so both callers racing each other, or a webhook
 * redelivery, issue each cancel once.
 *
 * @returns ids of the subscriptions it cancelled
 */
export async function cancelSupersededSubscriptions(
  stripe: Stripe,
  current: Stripe.Subscription
): Promise<string[]> {
  if (!isLiveSubscriptionStatus(current.status)) {
    return [];
  }

  const customerId =
    typeof current.customer === 'string' ? current.customer : current.customer.id;

  // Stripe filters by a single status, so list them all and filter here
  const subscriptions = await stripe.subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: 100,
  });

  const cancelled: string[] = [];
  for (const other of subscriptions.data) {
    if (
      other.id === current.id ||
      !BILLABLE_STATUSES.includes(other.status) ||
      !isSupersededBy(other, current)
    ) {
      continue;
    }
    await stripe.subscriptions.cancel(other.id, undefined, {
      idempotencyKey: `cancel-superseded:${current.id}:${other.id}`,
    });
    cancelled.push(other.id);
  }

  return cancelled;
}
