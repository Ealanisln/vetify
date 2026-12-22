/**
 * cancelSupersededSubscriptions: after a checkout is paid, every other
 * subscription of the customer that can still bill is cancelled, so a clinic
 * never ends up with two live subscriptions.
 */

import type Stripe from 'stripe';
import {
  cancelSupersededSubscriptions,
  isLiveSubscriptionStatus,
} from '@/lib/payments/superseded-subscriptions';

const list = jest.fn();
const cancel = jest.fn();
const stripeMock = { subscriptions: { list, cancel } } as unknown as Stripe;

const NOW = 1_800_000_000;
const DAY = 86400;

// Old subscriptions default to "created a month before the new one"
const sub = (id: string, status: string, created = NOW - 30 * DAY) =>
  ({ id, status, customer: 'cus_1', created }) as unknown as Stripe.Subscription;

describe('cancelSupersededSubscriptions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cancel.mockResolvedValue({});
  });

  it('cancels the other active, trialing and past_due subscriptions, never the new one', async () => {
    const current = sub('sub_new', 'active', NOW);
    list.mockResolvedValue({
      data: [
        current,
        sub('sub_old_active', 'active'),
        sub('sub_old_trialing', 'trialing'),
        sub('sub_old_past_due', 'past_due'),
      ],
    });

    const cancelled = await cancelSupersededSubscriptions(stripeMock, current);

    expect(list).toHaveBeenCalledWith({ customer: 'cus_1', status: 'all', limit: 100 });
    expect(cancelled).toEqual(['sub_old_active', 'sub_old_trialing', 'sub_old_past_due']);
    expect(cancel).toHaveBeenCalledTimes(3);
    expect(cancel).not.toHaveBeenCalledWith('sub_new', expect.anything(), expect.anything());
  });

  it('leaves subscriptions that are already finished or never started alone', async () => {
    const current = sub('sub_new', 'active', NOW);
    list.mockResolvedValue({
      data: [
        current,
        sub('sub_canceled', 'canceled'),
        sub('sub_incomplete', 'incomplete'),
        sub('sub_expired', 'incomplete_expired'),
        sub('sub_unpaid', 'unpaid'),
      ],
    });

    const cancelled = await cancelSupersededSubscriptions(stripeMock, current);

    expect(cancelled).toEqual([]);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('uses an idempotency key that is stable across the webhook and the checkout return', async () => {
    const current = sub('sub_new', 'trialing', NOW);
    list.mockResolvedValue({ data: [current, sub('sub_old', 'active')] });

    await cancelSupersededSubscriptions(stripeMock, current);

    expect(cancel).toHaveBeenCalledWith('sub_old', undefined, {
      idempotencyKey: 'cancel-superseded:sub_new:sub_old',
    });
  });

  it('never cancels a subscription newer than the one being processed', async () => {
    // A's event is delayed or redelivered after the clinic already paid B
    const a = sub('sub_a', 'active', NOW - DAY);
    const b = sub('sub_b', 'active', NOW);
    list.mockResolvedValue({ data: [b, a] });

    const cancelled = await cancelSupersededSubscriptions(stripeMock, a);

    expect(cancelled).toEqual([]);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('cancels the older one when the newer subscription is processed', async () => {
    const a = sub('sub_a', 'active', NOW - DAY);
    const b = sub('sub_b', 'active', NOW);
    list.mockResolvedValue({ data: [b, a] });

    const cancelled = await cancelSupersededSubscriptions(stripeMock, b);

    expect(cancelled).toEqual(['sub_a']);
  });

  it('breaks a same-second tie by id, so exactly one subscription survives whichever is processed', async () => {
    const a = sub('sub_a', 'active', NOW);
    const b = sub('sub_b', 'active', NOW);
    list.mockResolvedValue({ data: [a, b] });

    expect(await cancelSupersededSubscriptions(stripeMock, a)).toEqual([]);
    expect(await cancelSupersededSubscriptions(stripeMock, b)).toEqual(['sub_a']);
  });

  it.each(['incomplete', 'incomplete_expired', 'canceled', 'unpaid', 'past_due'])(
    'cancels nothing when the new subscription is %s (payment did not complete)',
    async (status) => {
      const current = sub('sub_new', status, NOW);
      list.mockResolvedValue({ data: [current, sub('sub_old', 'active')] });

      const cancelled = await cancelSupersededSubscriptions(stripeMock, current);

      expect(cancelled).toEqual([]);
      expect(list).not.toHaveBeenCalled();
      expect(cancel).not.toHaveBeenCalled();
    }
  );
});

describe('isLiveSubscriptionStatus', () => {
  it('treats only active and trialing as live', () => {
    expect(isLiveSubscriptionStatus('active')).toBe(true);
    expect(isLiveSubscriptionStatus('trialing')).toBe(true);
    expect(isLiveSubscriptionStatus('past_due')).toBe(false);
    expect(isLiveSubscriptionStatus('canceled')).toBe(false);
    expect(isLiveSubscriptionStatus('incomplete')).toBe(false);
  });
});
