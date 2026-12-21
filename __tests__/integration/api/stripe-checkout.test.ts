/* eslint-disable @typescript-eslint/no-explicit-any */
import { prismaMock } from '../../mocks/prisma';
import { NextRequest } from 'next/server';
import Stripe from 'stripe';

// Track redirect calls
let redirectUrl: string | null = null;

// Mock next/navigation redirect
jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    redirectUrl = url;
    const error = new Error('NEXT_REDIRECT');
    (error as any).digest = 'NEXT_REDIRECT';
    throw error;
  }),
}));

// Mock Stripe
const mockStripe = {
  checkout: {
    sessions: {
      retrieve: jest.fn(),
    },
  },
  subscriptions: {
    retrieve: jest.fn(),
    list: jest.fn(),
    cancel: jest.fn(),
  },
};

const mockHandleSubscriptionChange = jest.fn();

jest.mock('@/lib/payments/stripe', () => ({
  stripe: mockStripe,
  handleSubscriptionChange: mockHandleSubscriptionChange,
}));

// Import after mocks
import { GET } from '@/app/api/stripe/checkout/route';

// Test data factories
const createMockSession = (overrides = {}): Partial<Stripe.Checkout.Session> => ({
  id: 'cs_test_123',
  status: 'complete',
  payment_status: 'paid',
  mode: 'subscription',
  subscription: 'sub_test_123',
  customer: 'cus_test_123',
  ...overrides,
});

const SUB_CREATED = 1_800_000_000;

const createMockSubscription = (overrides = {}): Partial<Stripe.Subscription> => ({
  id: 'sub_test_123',
  status: 'active',
  customer: 'cus_test_123',
  created: SUB_CREATED,
  current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30,
  items: {
    data: [
      {
        plan: {
          product: 'prod_test_123',
        },
      },
    ],
  } as any,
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
  ...overrides,
});

// Helper to create mock request
const createMockRequest = (sessionId?: string) => {
  const url = sessionId
    ? `http://localhost:3000/api/stripe/checkout?session_id=${sessionId}`
    : 'http://localhost:3000/api/stripe/checkout';
  return new NextRequest(url);
};

describe('Stripe Checkout API Integration Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    redirectUrl = null;
    mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
    mockStripe.subscriptions.cancel.mockResolvedValue({});
    // Suppress console logs during tests
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Session Validation', () => {
    it('should redirect to error when session_id is missing', async () => {
      const request = createMockRequest();

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toBe('/precios?error=session_missing');
    });

    it('should redirect to error when session retrieval fails', async () => {
      mockStripe.checkout.sessions.retrieve.mockRejectedValue(new Error('Session not found'));
      const request = createMockRequest('invalid_session_id');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/precios?error=processing_failed');
    });

    it('should redirect to error when session status is not complete', async () => {
      const incompleteSession = createMockSession({ status: 'open' });
      mockStripe.checkout.sessions.retrieve.mockResolvedValue(incompleteSession);
      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toBe('/precios?error=session_incomplete');
    });

    it('should redirect to error when session status is expired', async () => {
      const expiredSession = createMockSession({ status: 'expired' });
      mockStripe.checkout.sessions.retrieve.mockResolvedValue(expiredSession);
      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toBe('/precios?error=session_incomplete');
    });
  });

  describe('Subscription Mode Validation', () => {
    it('should redirect to error when session mode is not subscription', async () => {
      const paymentSession = createMockSession({ mode: 'payment' });
      mockStripe.checkout.sessions.retrieve.mockResolvedValue(paymentSession);
      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toBe('/precios?error=subscription_missing');
    });

    it('should redirect to error when subscription ID is missing in session', async () => {
      const noSubSession = createMockSession({ subscription: null });
      mockStripe.checkout.sessions.retrieve.mockResolvedValue(noSubSession);
      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toBe('/precios?error=subscription_missing');
    });
  });

  describe('Webhook Sync - Success Cases', () => {
    it('should redirect to dashboard on successful paid subscription sync', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();
      const tenant = createMockTenant();

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/dashboard?success=subscription_created');
      expect(redirectUrl).toContain('plan=PROFESIONAL');
    });

    it('should redirect with trial_started for no_payment_required (trial)', async () => {
      const trialSession = createMockSession({ payment_status: 'no_payment_required' });
      const subscription = createMockSubscription({ status: 'trialing' });
      const tenant = createMockTenant({ planName: 'BASICO' });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(trialSession);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/dashboard?success=trial_started');
      expect(redirectUrl).toContain('plan=BASICO');
    });

    it('should redirect with trial_started for null payment_status (trial)', async () => {
      const trialSession = createMockSession({ payment_status: null });
      const subscription = createMockSubscription({ status: 'trialing' });
      const tenant = createMockTenant();

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(trialSession);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/dashboard?success=trial_started');
    });

    it('should URL encode special characters in plan name', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();
      const tenant = createMockTenant({ planName: 'Plan Profesional/Premium' });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('plan=Plan%20Profesional%2FPremium');
    });

    it('should use unknown plan name when tenant has no plan name', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();
      const tenant = createMockTenant({ planName: null });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('plan=unknown');
    });
  });

  describe('Sync-First Behavior (no polling)', () => {
    it('redirects without manual sync when the webhook already synced the tenant', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();
      const tenantSynced = createMockTenant();

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenantSynced as any);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/dashboard?success=subscription_created');
      expect(mockHandleSubscriptionChange).not.toHaveBeenCalled();
      expect(prismaMock.tenant.findUnique).toHaveBeenCalledTimes(1);
    });

    it('completes fast — never waits 10s polling for the webhook', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();
      const tenantNotSynced = createMockTenant({ stripeSubscriptionId: null });
      const tenantSynced = createMockTenant({ stripeSubscriptionId: 'sub_test_123' });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique
        .mockResolvedValueOnce(tenantNotSynced as any) // initial check
        .mockResolvedValue(tenantSynced as any);       // verification after sync
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest('cs_test_123');

      const start = Date.now();
      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      const elapsed = Date.now() - start;

      expect(elapsed).toBeLessThan(3000);
      expect(mockHandleSubscriptionChange).toHaveBeenCalledTimes(1);
    }, 5000);
  });

  describe('Manual Sync Fallback', () => {
    it('syncs manually right away when the webhook has not landed yet', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();
      const tenantNotSynced = createMockTenant({ stripeSubscriptionId: null });
      const tenantSynced = createMockTenant({ stripeSubscriptionId: 'sub_test_123' });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique
        .mockResolvedValueOnce(tenantNotSynced as any) // initial check: webhook not yet
        .mockResolvedValue(tenantSynced as any);       // verification after manual sync
      mockHandleSubscriptionChange.mockResolvedValue(true);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(mockHandleSubscriptionChange).toHaveBeenCalledWith(subscription);
      expect(redirectUrl).toContain('/dashboard?success=subscription_created');
      expect(redirectUrl).toContain('info=manual_sync');
    }, 5000);

    it('should redirect with warning when manual sync fails', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();
      const tenantNotSynced = createMockTenant({ stripeSubscriptionId: null });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenantNotSynced as any);
      mockHandleSubscriptionChange.mockRejectedValue(new Error('Sync failed'));

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/dashboard?success=subscription_created');
      expect(redirectUrl).toContain('warning=sync_pending');
      expect(redirectUrl).toContain('session_id=cs_test_123');
    }, 5000);

    it('should redirect with trial_started warning when manual sync fails for a trial', async () => {
      const session = createMockSession({ payment_status: 'no_payment_required' });
      const subscription = createMockSubscription({ status: 'trialing' });
      const tenantNotSynced = createMockTenant({ stripeSubscriptionId: null });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenantNotSynced as any);
      mockHandleSubscriptionChange.mockRejectedValue(new Error('Sync failed'));

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/dashboard?success=trial_started');
      expect(redirectUrl).toContain('warning=sync_pending');
    }, 5000);
  });

  describe('Superseded subscriptions (plan change through Checkout)', () => {
    const oldSubscription = {
      id: 'sub_old_123',
      status: 'active',
      customer: 'cus_test_123',
      created: SUB_CREATED - 86400 * 30,
    };
    const oldTrial = {
      id: 'sub_old_trial',
      status: 'trialing',
      customer: 'cus_test_123',
      created: SUB_CREATED - 86400 * 10,
    };

    it('does not cancel a newer subscription when the success URL of an older checkout is reloaded', async () => {
      // The clinic is stored on A, already paid B (not synced yet) and reloads A's URL
      const session = createMockSession({ subscription: 'sub_a' });
      const subscriptionA = createMockSubscription({ id: 'sub_a', created: SUB_CREATED - 3600 });
      const subscriptionB = createMockSubscription({ id: 'sub_b', created: SUB_CREATED });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscriptionA);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscriptionB, subscriptionA] });
      prismaMock.tenant.findUnique.mockResolvedValue(
        createMockTenant({ stripeSubscriptionId: 'sub_a' }) as any
      );

      await expect(GET(createMockRequest('cs_test_123'))).rejects.toThrow('NEXT_REDIRECT');

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('cancels the older subscription when the newer checkout returns', async () => {
      // Counterpart of the test above: B's own return is what removes A
      const session = createMockSession({ subscription: 'sub_b' });
      const subscriptionA = createMockSubscription({ id: 'sub_a', created: SUB_CREATED - 3600 });
      const subscriptionB = createMockSubscription({ id: 'sub_b', created: SUB_CREATED });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscriptionB);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscriptionB, subscriptionA] });
      prismaMock.tenant.findUnique
        .mockResolvedValueOnce(createMockTenant({ stripeSubscriptionId: 'sub_a' }) as any)
        .mockResolvedValue(createMockTenant({ stripeSubscriptionId: 'sub_b' }) as any);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      await expect(GET(createMockRequest('cs_test_123'))).rejects.toThrow('NEXT_REDIRECT');

      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_a', undefined, {
        idempotencyKey: 'cancel-superseded:sub_b:sub_a',
      });
    });

    it('cancels the old subscriptions after syncing the new one, without waiting for the webhook', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();
      const tenantOnOldPlan = createMockTenant({ stripeSubscriptionId: 'sub_old_123' });
      const tenantSynced = createMockTenant({ stripeSubscriptionId: 'sub_test_123' });
      const order: string[] = [];

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({
        data: [subscription, oldSubscription, oldTrial],
      });
      mockStripe.subscriptions.cancel.mockImplementation(async (id: string) => {
        order.push(`cancel:${id}`);
        return {};
      });
      prismaMock.tenant.findUnique
        .mockResolvedValueOnce(tenantOnOldPlan as any)
        .mockResolvedValue(tenantSynced as any);
      mockHandleSubscriptionChange.mockImplementation(async () => {
        order.push('sync');
        return true;
      });

      await expect(GET(createMockRequest('cs_test_123'))).rejects.toThrow('NEXT_REDIRECT');

      expect(order).toEqual(['sync', 'cancel:sub_old_123', 'cancel:sub_old_trial']);
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_old_123', undefined, {
        idempotencyKey: 'cancel-superseded:sub_test_123:sub_old_123',
      });
      expect(redirectUrl).toContain('/dashboard?success=subscription_created');
    });

    it('also cleans up when the webhook synced first but left an old subscription alive', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscription, oldSubscription] });
      prismaMock.tenant.findUnique.mockResolvedValue(createMockTenant() as any);

      await expect(GET(createMockRequest('cs_test_123'))).rejects.toThrow('NEXT_REDIRECT');

      expect(mockHandleSubscriptionChange).not.toHaveBeenCalled();
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_old_123', undefined, {
        idempotencyKey: 'cancel-superseded:sub_test_123:sub_old_123',
      });
    });

    it('keeps the old subscription when the new one could not be synced', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscription, oldSubscription] });
      prismaMock.tenant.findUnique.mockResolvedValue(
        createMockTenant({ stripeSubscriptionId: 'sub_old_123' }) as any
      );
      mockHandleSubscriptionChange.mockResolvedValue(false);

      await expect(GET(createMockRequest('cs_test_123'))).rejects.toThrow('NEXT_REDIRECT');

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
      expect(redirectUrl).toContain('warning=sync_pending');
    });

    it('keeps the old subscription when the checkout was not paid', async () => {
      const session = createMockSession({ payment_status: 'unpaid' });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [oldSubscription] });

      await expect(GET(createMockRequest('cs_test_123'))).rejects.toThrow('NEXT_REDIRECT');

      expect(redirectUrl).toBe('/precios?error=payment_failed');
      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('still lets the clinic in when cancelling the old subscription fails', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      mockStripe.subscriptions.list.mockResolvedValue({ data: [subscription, oldSubscription] });
      mockStripe.subscriptions.cancel.mockRejectedValue(new Error('Stripe is down'));
      prismaMock.tenant.findUnique
        .mockResolvedValueOnce(createMockTenant({ stripeSubscriptionId: 'sub_old_123' }) as any)
        .mockResolvedValue(createMockTenant() as any);
      mockHandleSubscriptionChange.mockResolvedValue(true);

      await expect(GET(createMockRequest('cs_test_123'))).rejects.toThrow('NEXT_REDIRECT');

      expect(redirectUrl).toContain('/dashboard?success=subscription_created');
      expect(redirectUrl).toContain('info=manual_sync');
    });
  });

  describe('Payment Status Handling', () => {
    it('should redirect to error for unpaid payment status', async () => {
      const unpaidSession = createMockSession({ payment_status: 'unpaid' });
      const subscription = createMockSubscription();
      const tenant = createMockTenant();

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(unpaidSession);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toBe('/precios?error=payment_failed');
    });
  });

  describe('Error Handling', () => {
    it('should redirect with error details when Stripe API fails', async () => {
      mockStripe.checkout.sessions.retrieve.mockRejectedValue(
        new Error('Stripe API error')
      );
      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/precios?error=processing_failed');
      expect(redirectUrl).toContain('Stripe%20API%20error');
    });

    it('should redirect with error when subscription retrieval fails during polling', async () => {
      const session = createMockSession();
      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockRejectedValue(new Error('Subscription not found'));

      const request = createMockRequest('cs_test_123');

      // The error propagates up and triggers the error redirect
      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/precios?error=processing_failed');
      expect(redirectUrl).toContain('Subscription%20not%20found');
    }, 5000);

    it('should handle subscription as string ID in session', async () => {
      const session = createMockSession({ subscription: 'sub_string_id' });
      const subscription = createMockSubscription({ id: 'sub_string_id' });
      const tenant = createMockTenant({ stripeSubscriptionId: 'sub_string_id' });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(mockStripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_string_id');
      expect(redirectUrl).toContain('/dashboard?success=subscription_created');
    });

    it('should handle subscription as object in session', async () => {
      const subscriptionObject = { id: 'sub_object_id' };
      const session = createMockSession({ subscription: subscriptionObject as any });
      const subscription = createMockSubscription({ id: 'sub_object_id' });
      const tenant = createMockTenant({ stripeSubscriptionId: 'sub_object_id' });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/dashboard?success=subscription_created');
    });
  });

  describe('Edge Cases', () => {
    it('should handle session with subscription but no tenant found', async () => {
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(null);
      mockHandleSubscriptionChange.mockResolvedValue(undefined);

      const request = createMockRequest('cs_test_123');

      // Should still succeed with manual sync attempt
      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain('/dashboard');
    }, 5000);

    it('should handle very long plan names', async () => {
      const longPlanName = 'A'.repeat(200);
      const session = createMockSession({ payment_status: 'paid' });
      const subscription = createMockSubscription();
      const tenant = createMockTenant({ planName: longPlanName });

      mockStripe.checkout.sessions.retrieve.mockResolvedValue(session);
      mockStripe.subscriptions.retrieve.mockResolvedValue(subscription);
      prismaMock.tenant.findUnique.mockResolvedValue(tenant as any);

      const request = createMockRequest('cs_test_123');

      await expect(GET(request)).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectUrl).toContain(`plan=${encodeURIComponent(longPlanName)}`);
    });
  });
});
