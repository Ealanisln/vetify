/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';
import { NextRequest } from 'next/server';
import Stripe from 'stripe';

// Mock headers
const mockHeadersGet = jest.fn();
jest.mock('next/headers', () => ({
  headers: jest.fn(() => ({
    get: mockHeadersGet,
    keys: () => ['stripe-signature'],
  })),
}));

// Mock Stripe
const mockStripe = {
  webhooks: {
    constructEvent: jest.fn(),
  },
  subscriptions: {
    retrieve: jest.fn(),
    list: jest.fn(),
    cancel: jest.fn(),
  },
  customers: {
    retrieve: jest.fn(),
  },
};

const mockHandleSubscriptionChange = jest.fn();

jest.mock('@/lib/payments/stripe', () => ({
  stripe: mockStripe,
  handleSubscriptionChange: mockHandleSubscriptionChange,
}));

// Mock admin notifications
const mockNotifyNewSubscriptionPayment = jest.fn();
const mockNotifyPaymentFailed = jest.fn();
jest.mock('@/lib/email/admin-notifications', () => ({
  notifyNewSubscriptionPayment: mockNotifyNewSubscriptionPayment,
  notifyPaymentFailed: mockNotifyPaymentFailed,
}));

// Mock Sentry so we can assert payment-issue capture without a real DSN
jest.mock('@sentry/nextjs', () => ({
  captureMessage: jest.fn(),
  captureException: jest.fn(),
}));

import { Prisma } from '@prisma/client';
import * as Sentry from '@sentry/nextjs';

// Import after mocks
import { POST } from '@/app/api/stripe/webhook/route';

// P2002 = unique constraint violation (duplicate Stripe event id on insert)
const makeP2002 = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

// Test data factories
// Subscriptions other than the default one are older unless a test says otherwise
const SUB_CREATED = 1_800_000_000;

const createMockSubscription = (overrides: Record<string, unknown> = {}): Partial<Stripe.Subscription> => ({
  id: 'sub_test_123',
  status: 'active',
  customer: 'cus_test_123',
  created: !overrides.id || overrides.id === 'sub_test_123' ? SUB_CREATED : SUB_CREATED - 86400 * 30,
  current_period_start: Math.floor(Date.now() / 1000),
  current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30,
  trial_start: null,
  trial_end: null,
  cancel_at_period_end: false,
  items: {
    data: [
      {
        plan: {
          product: 'prod_test_123',
        },
        price: {
          nickname: 'Plan Profesional',
          recurring: {
            interval: 'month',
          },
        },
      },
    ],
  } as any,
  ...overrides,
});

// Events sent in API version 2025-05-28.basil and later carry no billing
// period on the subscription (it moved to the subscription items)
const createBasilEventSubscription = (overrides: Record<string, unknown> = {}) => {
  const subscription: Record<string, unknown> = { ...createMockSubscription(overrides) };
  delete subscription.current_period_start;
  delete subscription.current_period_end;
  return subscription;
};

// The staff filter that finds the clinic owner (Staff has no `role` column)
const OWNER_STAFF_QUERY = {
  where: {
    isActive: true,
    email: { not: null },
    position: { in: ['Administrador', 'MANAGER'] },
  },
  orderBy: { createdAt: 'asc' },
  take: 1,
};

const createMockSession = (overrides = {}): Partial<Stripe.Checkout.Session> => ({
  id: 'cs_test_123',
  status: 'complete',
  payment_status: 'paid',
  mode: 'subscription',
  subscription: 'sub_test_123',
  customer: 'cus_test_123',
  ...overrides,
});

const createMockInvoice = (overrides = {}): Partial<Stripe.Invoice> => ({
  id: 'in_test_123',
  subscription: 'sub_test_123',
  customer: 'cus_test_123',
  status: 'paid',
  amount_paid: 59900,
  currency: 'mxn',
  ...overrides,
});

// Since API version 2025-03-31.basil the subscription of an invoice is under
// parent.subscription_details instead of invoice.subscription
const createBasilInvoice = (overrides: Record<string, unknown> = {}) => {
  const invoice: Record<string, unknown> = { ...createMockInvoice(overrides) };
  delete invoice.subscription;
  invoice.parent = {
    type: 'subscription_details',
    subscription_details: { subscription: 'sub_test_123', metadata: {} },
  };
  return invoice;
};

const createMockCustomer = (overrides = {}): Partial<Stripe.Customer> => ({
  id: 'cus_test_123',
  email: 'test@example.com',
  name: 'Test User',
  metadata: {
    tenantId: 'tenant-1',
  },
  ...overrides,
});

const createMockTenant = (overrides = {}) => ({
  id: 'tenant-1',
  name: 'Test Clinic',
  slug: 'test-clinic',
  stripeCustomerId: 'cus_test_123',
  stripeSubscriptionId: 'sub_test_123',
  subscriptionStatus: 'ACTIVE',
  planName: 'PROFESIONAL',
  staff: [
    {
      name: 'Test Owner',
      email: 'owner@test.com',
      position: 'Administrador',
      isActive: true,
    },
  ],
  ...overrides,
});

const createMockEvent = (type: string, data: any): Stripe.Event => ({
  id: 'evt_test_123',
  type: type as any,
  data: {
    object: data,
  },
  object: 'event',
  api_version: '2024-06-20',
  created: Math.floor(Date.now() / 1000),
  livemode: false,
  pending_webhooks: 0,
  request: null,
});

// Helper to create mock request
const createMockRequest = (body: any = {}): NextRequest => {
  const bodyString = typeof body === 'string' ? body : JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/stripe/webhook', {
    method: 'POST',
    body: bodyString,
  });
};

describe('Stripe Webhook API Integration Tests', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv, STRIPE_WEBHOOK_SECRET: 'whsec_test_secret' };
    mockHeadersGet.mockReturnValue('valid_signature');
    // Suppress console logs during tests
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  describe('Signature Verification', () => {
    it('should return 400 when stripe-signature header is missing', async () => {
      mockHeadersGet.mockReturnValue(null);
      const request = createMockRequest({});

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe('No se encontró la firma');
    });

    it('should return 500 when STRIPE_WEBHOOK_SECRET is not configured', async () => {
      delete process.env.STRIPE_WEBHOOK_SECRET;
      const request = createMockRequest({});

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe('Webhook secret not configured');
    });

    it('should return 400 when signature verification fails', async () => {
      mockStripe.webhooks.constructEvent.mockImplementation(() => {
        throw new Error('Invalid signature');
      });
      const request = createMockRequest({});

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe('Firma inválida');
    });

    it('should process valid signature successfully', async () => {
      const event = createMockEvent('unknown.event', {});
      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      const request = createMockRequest({});

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.received).toBe(true);
      expect(data.event_type).toBe('unknown.event');
    });
  });

  describe('checkout.session.completed Event', () => {
    it('should process subscription from checkout session', async () => {
      const session = createMockSession();
      const subscription = createMockSubscription();
      const event = createMockEvent('checkout.session.completed', session);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.received).toBe(true);
      expect(mockStripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_test_123');
      expect(mockHandleSubscriptionChange).toHaveBeenCalledWith(subscription);
    });

    it('should cancel duplicate active subscriptions for same customer', async () => {
      const session = createMockSession();
      const subscription = createMockSubscription();
      const duplicateSubscription = createMockSubscription({ id: 'sub_duplicate_123' });
      const event = createMockEvent('checkout.session.completed', session);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({
        data: [subscription, duplicateSubscription],
      });
      mockStripe.subscriptions.cancel.mockResolvedValue({});
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      await POST(request);

      // Should cancel the duplicate but not the current subscription.
      // The idempotency key is keyed on the pair (new, old) so a webhook
      // redelivery, our own retry or the checkout return handler racing the
      // webhook never issue the cancel twice.
      expect(mockStripe.subscriptions.list).toHaveBeenCalledWith({
        customer: 'cus_test_123',
        status: 'all',
        limit: 100,
      });
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_duplicate_123', undefined, {
        idempotencyKey: 'cancel-superseded:sub_test_123:sub_duplicate_123',
      });
    });

    it('should cancel a trialing subscription that the paid checkout replaces', async () => {
      const session = createMockSession();
      const subscription = createMockSubscription();
      const oldTrial = createMockSubscription({ id: 'sub_old_trial', status: 'trialing' });
      const event = createMockEvent('checkout.session.completed', session);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscription, oldTrial] });
      mockStripe.subscriptions.cancel.mockResolvedValue({});
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const response = await POST(createMockRequest({}));

      expect(response.status).toBe(200);
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_old_trial', undefined, {
        idempotencyKey: 'cancel-superseded:sub_test_123:sub_old_trial',
      });
    });

    it('should keep the old subscription when the new payment did not complete', async () => {
      const session = createMockSession({ payment_status: 'unpaid' });
      const subscription = createMockSubscription({ status: 'incomplete' });
      const oldSubscription = createMockSubscription({ id: 'sub_old_active' });
      const event = createMockEvent('checkout.session.completed', session);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscription, oldSubscription] });
      mockHandleSubscriptionChange.mockResolvedValue(true);

      await POST(createMockRequest({}));

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('should not cancel a newer subscription when an older checkout event arrives late', async () => {
      // Checkout A completed, its event was delayed; the clinic already paid B
      const session = createMockSession({ subscription: 'sub_a' });
      const subscriptionA = createMockSubscription({ id: 'sub_a', created: SUB_CREATED - 3600 });
      const subscriptionB = createMockSubscription({ id: 'sub_b', created: SUB_CREATED });
      const event = createMockEvent('checkout.session.completed', session);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscriptionA);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscriptionB, subscriptionA] });
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const response = await POST(createMockRequest({}));

      expect(response.status).toBe(200);
      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('should cancel the older subscription when the newer checkout event is processed', async () => {
      // Counterpart of the test above: B's own event is what removes A
      const session = createMockSession({ subscription: 'sub_b' });
      const subscriptionA = createMockSubscription({ id: 'sub_a', created: SUB_CREATED - 3600 });
      const subscriptionB = createMockSubscription({ id: 'sub_b', created: SUB_CREATED });
      const event = createMockEvent('checkout.session.completed', session);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscriptionB);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscriptionB, subscriptionA] });
      mockStripe.subscriptions.cancel.mockResolvedValue({});
      mockHandleSubscriptionChange.mockResolvedValue(true);

      await POST(createMockRequest({}));

      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_a', undefined, {
        idempotencyKey: 'cancel-superseded:sub_b:sub_a',
      });
    });

    it('should sync the new subscription before cancelling the old one', async () => {
      const session = createMockSession();
      const subscription = createMockSubscription();
      const oldSubscription = createMockSubscription({ id: 'sub_old_active' });
      const event = createMockEvent('checkout.session.completed', session);
      const order: string[] = [];

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscription, oldSubscription] });
      mockStripe.subscriptions.cancel.mockImplementation(async () => {
        order.push('cancel');
        return {};
      });
      mockHandleSubscriptionChange.mockImplementation(async () => {
        order.push('sync');
        return true;
      });

      await POST(createMockRequest({}));

      expect(order).toEqual(['sync', 'cancel']);
    });

    it('should keep the old subscription when the new one could not be synced', async () => {
      const session = createMockSession();
      const subscription = createMockSubscription();
      const oldSubscription = createMockSubscription({ id: 'sub_old_active' });
      const event = createMockEvent('checkout.session.completed', session);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscription, oldSubscription] });
      mockHandleSubscriptionChange.mockResolvedValue(false);

      const response = await POST(createMockRequest({}));

      // 500 makes Stripe redeliver; the retry cancels once the sync works
      expect(response.status).toBe(500);
      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('should not cancel any subscriptions when only one exists', async () => {
      const session = createMockSession();
      const subscription = createMockSubscription();
      const event = createMockEvent('checkout.session.completed', session);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscription] });
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      await POST(request);

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('should skip processing when session mode is not subscription', async () => {
      const paymentSession = createMockSession({ mode: 'payment' });
      const event = createMockEvent('checkout.session.completed', paymentSession);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);

      const request = createMockRequest({});
      const response = await POST(request);

      expect(response.status).toBe(200);
      expect(mockStripe.subscriptions.retrieve).not.toHaveBeenCalled();
      expect(mockHandleSubscriptionChange).not.toHaveBeenCalled();
    });

    it('should skip processing when session has no subscription', async () => {
      const noSubSession = createMockSession({ subscription: null });
      const event = createMockEvent('checkout.session.completed', noSubSession);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);

      const request = createMockRequest({});
      const response = await POST(request);

      expect(response.status).toBe(200);
      expect(mockStripe.subscriptions.retrieve).not.toHaveBeenCalled();
    });
  });

  describe('customer.subscription.updated Event', () => {
    it('should process subscription update', async () => {
      const subscription = createMockSubscription();
      const event = createMockEvent('customer.subscription.updated', subscription);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.received).toBe(true);
      expect(mockHandleSubscriptionChange).toHaveBeenCalledWith(subscription);
    });

    it('should handle subscription status change to canceled', async () => {
      const canceledSubscription = createMockSubscription({ status: 'canceled' });
      const event = createMockEvent('customer.subscription.updated', canceledSubscription);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(canceledSubscription);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      await POST(request);

      expect(mockHandleSubscriptionChange).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'canceled' })
      );
    });

    it('should handle subscription status change to trialing', async () => {
      const trialingSubscription = createMockSubscription({
        status: 'trialing',
        trial_start: Math.floor(Date.now() / 1000),
        trial_end: Math.floor(Date.now() / 1000) + 86400 * 30,
      });
      const event = createMockEvent('customer.subscription.updated', trialingSubscription);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(trialingSubscription);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      await POST(request);

      expect(mockHandleSubscriptionChange).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'trialing' })
      );
    });

    it('should handle subscription with cancel_at_period_end', async () => {
      const cancelAtEndSubscription = createMockSubscription({
        cancel_at_period_end: true,
      });
      const event = createMockEvent('customer.subscription.updated', cancelAtEndSubscription);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(cancelAtEndSubscription);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      await POST(request);

      expect(mockHandleSubscriptionChange).toHaveBeenCalledWith(
        expect.objectContaining({ cancel_at_period_end: true })
      );
    });
  });

  describe('subscription events without billing period (API 2025-05-28.basil)', () => {
    it('should sync the subscription retrieved with the pinned client, not the event object', async () => {
      const eventSubscription = createBasilEventSubscription({ status: 'past_due' });
      const retrieved = createMockSubscription({ status: 'past_due' });
      const event = createMockEvent('customer.subscription.updated', eventSubscription);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(retrieved);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const response = await POST(createMockRequest({}));

      expect(response.status).toBe(200);
      expect(mockStripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_test_123');
      expect(mockHandleSubscriptionChange).toHaveBeenCalledTimes(1);
      const synced = mockHandleSubscriptionChange.mock.calls[0][0];
      expect(synced.status).toBe('past_due');
      expect(synced.current_period_start).toEqual(expect.any(Number));
      expect(synced.current_period_end).toEqual(expect.any(Number));
    });

    it('should sync a deleted subscription with its billing period', async () => {
      const eventSubscription = createBasilEventSubscription({ status: 'canceled' });
      const retrieved = createMockSubscription({ status: 'canceled' });
      const event = createMockEvent('customer.subscription.deleted', eventSubscription);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(retrieved);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const response = await POST(createMockRequest({}));

      expect(response.status).toBe(200);
      expect(mockStripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_test_123');
      const synced = mockHandleSubscriptionChange.mock.calls[0][0];
      expect(synced.status).toBe('canceled');
      expect(synced.current_period_end).toEqual(expect.any(Number));
    });

    it('should return 500 so Stripe retries when the subscription cannot be retrieved', async () => {
      const event = createMockEvent(
        'customer.subscription.updated',
        createBasilEventSubscription()
      );

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockRejectedValue(new Error('Stripe is unreachable'));

      const response = await POST(createMockRequest({}));

      expect(response.status).toBe(500);
      expect(mockHandleSubscriptionChange).not.toHaveBeenCalled();
    });
  });

  describe('customer.subscription.deleted Event', () => {
    it('should process subscription deletion', async () => {
      const subscription = createMockSubscription({ status: 'canceled' });
      const event = createMockEvent('customer.subscription.deleted', subscription);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.received).toBe(true);
      expect(mockHandleSubscriptionChange).toHaveBeenCalledWith(subscription);
    });
  });

  describe('invoice.payment_succeeded Event', () => {
    it('should sync subscription on payment success', async () => {
      const invoice = createMockInvoice();
      const subscription = createMockSubscription();
      const customer = createMockCustomer();
      const tenant = createMockTenant();
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(customer);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);
      mockHandleSubscriptionChange.mockResolvedValue(undefined);
      mockNotifyNewSubscriptionPayment.mockResolvedValue({ success: true });

      const request = createMockRequest({});
      const response = await POST(request);

      expect(response.status).toBe(200);
      expect(mockStripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_test_123');
      expect(mockHandleSubscriptionChange).toHaveBeenCalledWith(subscription);
    });

    it('should send admin notification on payment success', async () => {
      const invoice = createMockInvoice();
      const subscription = createMockSubscription();
      const customer = createMockCustomer();
      const tenant = createMockTenant();
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(customer);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);
      mockHandleSubscriptionChange.mockResolvedValue(undefined);
      mockNotifyNewSubscriptionPayment.mockResolvedValue({ success: true });

      const request = createMockRequest({});
      await POST(request);

      expect(mockNotifyNewSubscriptionPayment).toHaveBeenCalledWith(
        expect.objectContaining({
          userName: 'Test Owner',
          userEmail: 'owner@test.com',
          tenantId: 'tenant-1',
          tenantName: 'Test Clinic',
          tenantSlug: 'test-clinic',
          planName: 'Plan Profesional',
          planAmount: 59900,
          currency: 'mxn',
          billingInterval: 'month',
          stripeCustomerId: 'cus_test_123',
          stripeSubscriptionId: 'sub_test_123',
        })
      );
    });

    it('should process an invoice that names its subscription under parent (API basil)', async () => {
      const subscription = createMockSubscription();
      const event = createMockEvent('invoice.payment_succeeded', createBasilInvoice());

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(createMockCustomer());
      prismaMock.tenant.findUnique.mockResolvedValue(createMockTenant() as any);
      mockHandleSubscriptionChange.mockResolvedValue(true);
      mockNotifyNewSubscriptionPayment.mockResolvedValue({ success: true });

      const response = await POST(createMockRequest({}));

      expect(response.status).toBe(200);
      expect(mockStripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_test_123');
      expect(mockHandleSubscriptionChange).toHaveBeenCalledWith(subscription);
      expect(mockNotifyNewSubscriptionPayment).toHaveBeenCalledWith(
        expect.objectContaining({ stripeSubscriptionId: 'sub_test_123', planAmount: 59900 })
      );
    });

    it('should look up the clinic owner by staff position', async () => {
      const event = createMockEvent('invoice.payment_succeeded', createMockInvoice());

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(createMockSubscription());
      mockStripe.customers.retrieve.mockResolvedValue(createMockCustomer());
      prismaMock.tenant.findUnique.mockResolvedValue(createMockTenant() as any);
      mockHandleSubscriptionChange.mockResolvedValue(true);
      mockNotifyNewSubscriptionPayment.mockResolvedValue({ success: true });

      await POST(createMockRequest({}));

      expect(prismaMock.tenant.findUnique).toHaveBeenCalledWith({
        where: { id: 'tenant-1' },
        include: { staff: OWNER_STAFF_QUERY },
      });
    });

    it('should handle notification failure gracefully', async () => {
      const invoice = createMockInvoice();
      const subscription = createMockSubscription();
      const customer = createMockCustomer();
      const tenant = createMockTenant();
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(customer);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);
      mockHandleSubscriptionChange.mockResolvedValue(undefined);
      mockNotifyNewSubscriptionPayment.mockRejectedValue(new Error('Email failed'));

      const request = createMockRequest({});
      const response = await POST(request);

      // Should still succeed even if notification fails
      expect(response.status).toBe(200);
    });

    it('should skip notification when customer has no tenant metadata', async () => {
      const invoice = createMockInvoice();
      const subscription = createMockSubscription();
      const customer = createMockCustomer({ metadata: {} });
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(customer);
      mockHandleSubscriptionChange.mockResolvedValue(undefined);

      const request = createMockRequest({});
      await POST(request);

      expect(mockNotifyNewSubscriptionPayment).not.toHaveBeenCalled();
    });

    it('should skip notification when tenant has no owner', async () => {
      const invoice = createMockInvoice();
      const subscription = createMockSubscription();
      const customer = createMockCustomer();
      const tenantNoOwner = createMockTenant({ staff: [] });
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(customer);
      prismaMock.tenant.findUnique.mockResolvedValue(tenantNoOwner as any);
      mockHandleSubscriptionChange.mockResolvedValue(undefined);

      const request = createMockRequest({});
      await POST(request);

      expect(mockNotifyNewSubscriptionPayment).not.toHaveBeenCalled();
    });

    it('should skip processing when invoice has no subscription', async () => {
      const invoiceNoSub = createMockInvoice({ subscription: null });
      const event = createMockEvent('invoice.payment_succeeded', invoiceNoSub);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);

      const request = createMockRequest({});
      await POST(request);

      expect(mockStripe.subscriptions.retrieve).not.toHaveBeenCalled();
      expect(mockHandleSubscriptionChange).not.toHaveBeenCalled();
    });

    it('should handle annual billing interval correctly', async () => {
      const invoice = createMockInvoice();
      const subscription = createMockSubscription({
        items: {
          data: [
            {
              plan: { product: 'prod_test_123' },
              price: {
                nickname: 'Plan Anual',
                recurring: { interval: 'year' },
              },
            },
          ],
        } as any,
      });
      const customer = createMockCustomer();
      const tenant = createMockTenant();
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(customer);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);
      mockHandleSubscriptionChange.mockResolvedValue(undefined);
      mockNotifyNewSubscriptionPayment.mockResolvedValue({ success: true });

      const request = createMockRequest({});
      await POST(request);

      expect(mockNotifyNewSubscriptionPayment).toHaveBeenCalledWith(
        expect.objectContaining({
          billingInterval: 'year',
        })
      );
    });
  });

  describe('invoice.payment_failed Event', () => {
    it('should handle payment failed gracefully', async () => {
      const failedInvoice = createMockInvoice({ status: 'open' });
      const event = createMockEvent('invoice.payment_failed', failedInvoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);

      const request = createMockRequest({});
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.received).toBe(true);
      // Should not try to sync subscription on failed payment
      expect(mockHandleSubscriptionChange).not.toHaveBeenCalled();
    });

    it('should report the subscription of a failed invoice that names it under parent (API basil)', async () => {
      const event = createMockEvent(
        'invoice.payment_failed',
        createBasilInvoice({ status: 'open', amount_due: 59900 })
      );

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.customers.retrieve.mockResolvedValue(createMockCustomer());
      prismaMock.tenant.findUnique.mockResolvedValue(createMockTenant() as any);
      mockNotifyPaymentFailed.mockResolvedValue({ success: true });

      await POST(createMockRequest({}));

      expect(mockNotifyPaymentFailed).toHaveBeenCalledWith(
        expect.objectContaining({ stripeSubscriptionId: 'sub_test_123' })
      );
    });

    it('should notify Vetify with the clinic owner found by staff position', async () => {
      const failedInvoice = createMockInvoice({ status: 'open', amount_due: 59900 });
      const event = createMockEvent('invoice.payment_failed', failedInvoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.customers.retrieve.mockResolvedValue(createMockCustomer());
      prismaMock.tenant.findUnique.mockResolvedValue(createMockTenant() as any);
      mockNotifyPaymentFailed.mockResolvedValue({ success: true });

      const response = await POST(createMockRequest({}));

      expect(response.status).toBe(200);
      expect(prismaMock.tenant.findUnique).toHaveBeenCalledWith({
        where: { id: 'tenant-1' },
        include: { staff: OWNER_STAFF_QUERY },
      });
      expect(mockNotifyPaymentFailed).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantName: 'Test Clinic',
          userName: 'Test Owner',
          userEmail: 'owner@test.com',
          invoiceId: 'in_test_123',
          amountDue: 59900,
        })
      );
    });
  });

  describe('Unknown Event Types', () => {
    it('should handle unknown event type gracefully', async () => {
      const event = createMockEvent('some.unknown.event', { id: 'test' });
      mockStripe.webhooks.constructEvent.mockReturnValue(event);

      const request = createMockRequest({});
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.received).toBe(true);
      expect(data.event_type).toBe('some.unknown.event');
    });

    it('should handle product.created event (unhandled)', async () => {
      const event = createMockEvent('product.created', { id: 'prod_123' });
      mockStripe.webhooks.constructEvent.mockReturnValue(event);

      const request = createMockRequest({});
      const response = await POST(request);

      expect(response.status).toBe(200);
    });
  });

  describe('Error Handling', () => {
    it('should return 500 on processing error for checkout.session.completed', async () => {
      const session = createMockSession();
      const event = createMockEvent('checkout.session.completed', session);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockRejectedValue(new Error('Stripe API error'));

      const request = createMockRequest({});
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe('Error al procesar webhook');
      expect(data.details).toBe('Stripe API error');
    });

    it('should return 500 on processing error for subscription.updated', async () => {
      const subscription = createMockSubscription();
      const event = createMockEvent('customer.subscription.updated', subscription);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockHandleSubscriptionChange.mockRejectedValue(new Error('Database error'));

      const request = createMockRequest({});
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe('Error al procesar webhook');
    });

    it('should handle non-Error exceptions', async () => {
      const subscription = createMockSubscription();
      const event = createMockEvent('customer.subscription.updated', subscription);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockHandleSubscriptionChange.mockRejectedValue('String error');

      const request = createMockRequest({});
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.details).toBe('Unknown error');
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty request body', async () => {
      mockHeadersGet.mockReturnValue('valid_signature');
      mockStripe.webhooks.constructEvent.mockImplementation(() => {
        throw new Error('Invalid payload');
      });

      const request = createMockRequest('');
      const response = await POST(request);

      expect(response.status).toBe(400);
    });

    it('should handle subscription retrieval returning string subscription ID', async () => {
      const invoice = createMockInvoice({ subscription: 'sub_string_id' });
      const subscription = createMockSubscription({ id: 'sub_string_id' });
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(createMockCustomer({ metadata: {} }));
      mockHandleSubscriptionChange.mockResolvedValue(undefined);

      const request = createMockRequest({});
      await POST(request);

      expect(mockStripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_string_id');
    });

    it('should handle multiple duplicate subscriptions', async () => {
      const session = createMockSession();
      const subscription = createMockSubscription();
      const duplicate1 = createMockSubscription({ id: 'sub_dup_1' });
      const duplicate2 = createMockSubscription({ id: 'sub_dup_2' });
      const event = createMockEvent('checkout.session.completed', session);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({
        data: [subscription, duplicate1, duplicate2],
      });
      mockStripe.subscriptions.cancel.mockResolvedValue({});
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      await POST(request);

      // Should cancel both duplicates, each with its own idempotency key
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(2);
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_dup_1', undefined, {
        idempotencyKey: 'cancel-superseded:sub_test_123:sub_dup_1',
      });
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_dup_2', undefined, {
        idempotencyKey: 'cancel-superseded:sub_test_123:sub_dup_2',
      });
    });

    it('should use fallback plan name when price has no nickname', async () => {
      const invoice = createMockInvoice();
      const subscription = createMockSubscription({
        items: {
          data: [
            {
              plan: { product: 'prod_test_123' },
              price: {
                nickname: null,
                recurring: { interval: 'month' },
              },
            },
          ],
        } as any,
      });
      const customer = createMockCustomer();
      const tenant = createMockTenant();
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(customer);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);
      mockHandleSubscriptionChange.mockResolvedValue(undefined);
      mockNotifyNewSubscriptionPayment.mockResolvedValue({ success: true });

      const request = createMockRequest({});
      await POST(request);

      expect(mockNotifyNewSubscriptionPayment).toHaveBeenCalledWith(
        expect.objectContaining({
          planName: 'Plan Desconocido',
        })
      );
    });

    it('should handle customer retrieval error during notification', async () => {
      const invoice = createMockInvoice();
      const subscription = createMockSubscription();
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockRejectedValue(new Error('Customer not found'));
      mockHandleSubscriptionChange.mockResolvedValue(undefined);

      const request = createMockRequest({});
      const response = await POST(request);

      // Should still succeed - notification is non-blocking
      expect(response.status).toBe(200);
    });

    it('should handle tenant not found during notification', async () => {
      const invoice = createMockInvoice();
      const subscription = createMockSubscription();
      const customer = createMockCustomer();
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(customer);
      prismaMock.tenant.findUnique.mockResolvedValue(null);
      mockHandleSubscriptionChange.mockResolvedValue(undefined);

      const request = createMockRequest({});
      const response = await POST(request);

      expect(response.status).toBe(200);
      expect(mockNotifyNewSubscriptionPayment).not.toHaveBeenCalled();
    });

    it('should capture Sentry warning (but still 200) when sync returns false on paid invoice', async () => {
      const invoice = createMockInvoice();
      const subscription = createMockSubscription();
      const event = createMockEvent('invoice.payment_succeeded', invoice);

      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.customers.retrieve.mockResolvedValue(createMockCustomer({ metadata: {} }));
      // Sync explicitly fails for a paid invoice
      mockHandleSubscriptionChange.mockResolvedValue(false);

      const request = createMockRequest({});
      const response = await POST(request);

      // Payment cleared → we must NOT 500, but we MUST surface the failure
      expect(response.status).toBe(200);
      expect(Sentry.captureMessage).toHaveBeenCalledWith(
        'Webhook: subscription sync failed on invoice.payment_succeeded',
        expect.objectContaining({
          level: 'warning',
          tags: expect.objectContaining({ issue: 'sync_failed_invoice' }),
        })
      );
    });
  });

  describe('Idempotency (StripeWebhookEvent)', () => {
    it('should record every received event keyed by Stripe event id', async () => {
      const event = createMockEvent('customer.subscription.updated', createMockSubscription());
      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      await POST(request);

      expect(prismaMock.stripeWebhookEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            id: 'evt_test_123',
            type: 'customer.subscription.updated',
            status: 'RECEIVED',
          }),
        })
      );
      // On success the event is marked PROCESSED
      expect(prismaMock.stripeWebhookEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'evt_test_123' },
          data: expect.objectContaining({ status: 'PROCESSED' }),
        })
      );
    });

    it('should SKIP a duplicate event that was already PROCESSED (no double side effects)', async () => {
      const event = createMockEvent('invoice.payment_succeeded', createMockInvoice());
      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      // Insert collides → already-seen event, and it was fully processed before
      prismaMock.stripeWebhookEvent.create.mockRejectedValue(makeP2002());
      prismaMock.stripeWebhookEvent.findUnique.mockResolvedValue({
        id: 'evt_test_123',
        status: 'PROCESSED',
      } as any);

      const request = createMockRequest({});
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.duplicate).toBe(true);
      // Critical: the non-idempotent work must NOT run again
      expect(mockStripe.subscriptions.retrieve).not.toHaveBeenCalled();
      expect(mockHandleSubscriptionChange).not.toHaveBeenCalled();
    });

    it('should REPROCESS a duplicate whose previous attempt never finished', async () => {
      const event = createMockEvent('customer.subscription.updated', createMockSubscription());
      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      prismaMock.stripeWebhookEvent.create.mockRejectedValue(makeP2002());
      // Recorded earlier but stuck in RECEIVED (a prior crash) → safe to retry
      prismaMock.stripeWebhookEvent.findUnique.mockResolvedValue({
        id: 'evt_test_123',
        status: 'RECEIVED',
      } as any);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      const response = await POST(request);

      expect(response.status).toBe(200);
      // Attempt counter bumped
      expect(prismaMock.stripeWebhookEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'evt_test_123' },
          data: expect.objectContaining({ attempts: { increment: 1 } }),
        })
      );
      // And processing actually runs
      expect(mockHandleSubscriptionChange).toHaveBeenCalled();
    });

    it('should still process the event if the idempotency record write fails for a non-P2002 reason', async () => {
      const event = createMockEvent('customer.subscription.updated', createMockSubscription());
      mockStripe.webhooks.constructEvent.mockReturnValue(event);
      // Some other DB error — we must not drop a real payment event
      prismaMock.stripeWebhookEvent.create.mockRejectedValue(new Error('connection reset'));
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest({});
      const response = await POST(request);

      expect(response.status).toBe(200);
      expect(mockHandleSubscriptionChange).toHaveBeenCalled();
    });
  });
});
