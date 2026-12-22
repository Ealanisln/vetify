import Stripe from 'stripe';
import { redirect } from 'next/navigation';
import * as Sentry from '@sentry/nextjs';
import { prisma } from '../prisma';
import { isLaunchPromotionActive, PRICING_CONFIG, isStripeInLiveMode } from '../pricing-config';
import { getActivePromotion, checkPromotionAvailability } from '../promotions/queries';
import { computeRetentionEndsAt } from '../retention/constants';
import { checkoutCurrency } from './billing-prices';
import { isLiveSubscriptionStatus } from './superseded-subscriptions';

import type { Tenant, SubscriptionStatus, PlanType } from '@prisma/client';

// Type for Stripe subscription creation data
interface StripeSubscriptionData {
  metadata: {
    tenantId: string;
    planKey: string;
    userId: string;
    hadLocalTrial: string;
    promotionId?: string;
    promotionCode?: string;
  };
  trial_period_days?: number;
}

// Type for Stripe checkout session configuration
interface StripeCheckoutSessionConfig {
  customer: string;
  // Selects the matching currency_option on the price; omitted for MXN (base)
  currency?: string;
  payment_method_types: string[];
  line_items: Array<{
    price: string;
    quantity: number;
  }>;
  mode: 'subscription';
  success_url: string;
  cancel_url: string;
  subscription_data: StripeSubscriptionData;
  locale: string;
  metadata: {
    tenantId: string;
    planKey: string;
    userId: string;
    billingInterval: string;
  };
  discounts?: Array<{
    coupon: string;
  }>;
  allow_promotion_codes?: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_STRIPE_TRIAL_DAYS = 30;

/**
 * Has this clinic already had a trial, local or in Stripe?
 *
 * Every signup creates a local trial and a TenantSubscription row.
 * `trialEndsAt` alone is not a reliable signal: it is cleared when the clinic
 * pays, so a clinic that paid, cancelled and came back looked brand new.
 */
async function hasHadTrial(tenant: Tenant): Promise<boolean> {
  if (tenant.trialEndsAt || tenant.stripeSubscriptionId) {
    return true;
  }

  const subscriptionRow = await prisma.tenantSubscription.findUnique({
    where: { tenantId: tenant.id },
    select: { id: true },
  });

  return subscriptionRow !== null;
}

/**
 * Whole days left of the trial the clinic is in right now (0 if none).
 * Rounded up, minimum 1: Stripe does not accept a shorter trial_period_days.
 */
function remainingTrialDays(tenant: Tenant): number {
  if (tenant.subscriptionStatus !== 'TRIALING' || !tenant.trialEndsAt) {
    return 0;
  }

  const msLeft = tenant.trialEndsAt.getTime() - Date.now();
  return msLeft > 0 ? Math.ceil(msLeft / DAY_MS) : 0;
}

/**
 * Trial days for a new Checkout session, and the promotion that still applies.
 *
 * - A clinic that never had a trial gets the FREE_TRIAL promotion, or the
 *   default 30 Stripe trial days.
 * - A clinic that already had one gets neither. An active FREE_TRIAL
 *   promotion is downgraded to "no promotion" so promo codes and referral
 *   coupons still work.
 * - A clinic still inside its trial that pays early under a FREE_TRIAL
 *   promotion keeps the days it has left, not a fresh promotion on top.
 */
async function resolveCheckoutTrial(
  tenant: Tenant,
  promoResult: CheckoutPromotionResult
): Promise<{ promoResult: CheckoutPromotionResult; trialDays?: number; hadTrial: boolean }> {
  const hadTrial = await hasHadTrial(tenant);

  if (promoResult.type === 'FREE_TRIAL') {
    if (!hadTrial) {
      return { promoResult, trialDays: promoResult.trialDays, hadTrial };
    }

    const daysLeft = remainingTrialDays(tenant);
    if (daysLeft > 0) {
      return { promoResult, trialDays: daysLeft, hadTrial };
    }

    return { promoResult: { type: 'NONE', allowPromoCodes: true }, hadTrial };
  }

  return {
    promoResult,
    trialDays: hadTrial ? undefined : DEFAULT_STRIPE_TRIAL_DAYS,
    hadTrial,
  };
}

/**
 * Resolve the active promotion for a checkout session.
 * Checks DB for active promotions and determines what to apply.
 */
type CheckoutPromotionResult =
  | { type: 'FREE_TRIAL'; trialDays: number; promotionId: string; promotionCode: string }
  | { type: 'DISCOUNT'; discountCoupon: string }
  | { type: 'NONE'; allowPromoCodes: true };

async function resolveCheckoutPromotion(
  planKey?: string
): Promise<CheckoutPromotionResult> {
  try {
    const promo = await getActivePromotion();
    if (!promo) {
      return { type: 'NONE', allowPromoCodes: true };
    }

    // Check if this plan is applicable
    if (promo.applicablePlans.length > 0 && planKey) {
      const normalizedPlanKey = planKey.toUpperCase();
      if (!promo.applicablePlans.includes(normalizedPlanKey)) {
        return { type: 'NONE', allowPromoCodes: true };
      }
    }

    if (promo.promotionType === 'FREE_TRIAL' && promo.trialDays) {
      // Check availability (spots remaining)
      const { available } = await checkPromotionAvailability(promo.id);
      if (available) {
        return {
          type: 'FREE_TRIAL',
          trialDays: promo.trialDays,
          promotionId: promo.id,
          promotionCode: promo.code,
        };
      }
      // Sold out — fall through to no promo
      return { type: 'NONE', allowPromoCodes: true };
    }

    if (promo.promotionType === 'DISCOUNT' && promo.stripeCouponId) {
      return { type: 'DISCOUNT', discountCoupon: promo.stripeCouponId };
    }

    // Legacy: check static launch promotion
    if (isLaunchPromotionActive()) {
      return { type: 'DISCOUNT', discountCoupon: PRICING_CONFIG.LAUNCH_PROMOTION.couponCode };
    }

    return { type: 'NONE', allowPromoCodes: true };
  } catch (error) {
    console.error('Error resolving checkout promotion:', error);
    // Fallback to legacy
    if (isLaunchPromotionActive()) {
      return { type: 'DISCOUNT', discountCoupon: PRICING_CONFIG.LAUNCH_PROMOTION.couponCode };
    }
    return { type: 'NONE', allowPromoCodes: true };
  }
}

/**
 * CONFIGURACIÓN DE IMPUESTOS PARA MÉXICO
 * 
 * Para el IVA del 16% en México, este código utiliza:
 * 1. `automatic_tax: { enabled: true }` - Stripe calcula automáticamente el IVA
 * 2. `tax_id_collection: { enabled: true }` - Permite recopilar RFC del cliente
 * 3. `customer_update: { name: 'auto', address: 'auto' }` - Actualiza datos automáticamente
 * 
 * CONFIGURACIÓN REQUERIDA EN STRIPE DASHBOARD:
 * 1. Ir a Configuración > Impuestos en tu dashboard de Stripe
 * 2. Habilitar "Automatic tax calculation"
 * 3. Configurar México como jurisdicción fiscal con 16% de IVA
 * 4. Configurar productos como "Servicios digitales" que están sujetos a IVA
 * 
 * Para más información: https://stripe.com/docs/tax/set-up
 */

// Seleccionar la key de Stripe disponible
// La prioridad es: STRIPE_SECRET_KEY_LIVE > STRIPE_SECRET_KEY
// El tipo de key (sk_live_ vs sk_test_) determina si usamos precios LIVE o TEST
// Esto es manejado automáticamente por isStripeInLiveMode() en pricing-config.ts
const stripeSecretKey = process.env.STRIPE_SECRET_KEY_LIVE || process.env.STRIPE_SECRET_KEY || '';

if (!stripeSecretKey) {
  throw new Error(
    'No Stripe secret key configured. ' +
    'Please set STRIPE_SECRET_KEY_LIVE or STRIPE_SECRET_KEY in your environment variables.'
  );
}

// Stripe client configuration
const stripe = new Stripe(stripeSecretKey, {
  apiVersion: '2024-06-20',
  typescript: true,
});

// IDs de productos TEST (Sandbox - Vetify sandbox)
const TEST_PRODUCTS = {
  BASICO: 'prod_TGDXKD2ksDenYm',
  PROFESIONAL: 'prod_TGDXLJxNFGsF9X',
  CORPORATIVO: 'prod_TGDXxUkqhta3cp'
} as const;

const TEST_PRICES = {
  BASICO: {
    monthly: 'price_1SJh6nPwxz1bHxlHQ15mCTij',
    annual: 'price_1SJh6oPwxz1bHxlH1gXSEuSF',
  },
  PROFESIONAL: {
    monthly: 'price_1SJh6oPwxz1bHxlHkJudNKvL',
    annual: 'price_1SJh6pPwxz1bHxlHcMip7KIU',
  },
  CORPORATIVO: {
    monthly: 'price_1SJh6pPwxz1bHxlHY9cnLnPw',
    annual: 'price_1SJh6qPwxz1bHxlHd3ud2WZ3',
  }
} as const;

// IDs de productos PRODUCTION (Live - Vetify)
// Fallback values are provided for backward compatibility, but should be set via env vars in production
const PRODUCTION_PRODUCTS = {
  BASICO: process.env.STRIPE_PRODUCT_BASICO_LIVE || 'prod_TOO1tpvYblty9Y',
  PROFESIONAL: process.env.STRIPE_PRODUCT_PROFESIONAL_LIVE || 'prod_TOO1RsH4C7mQmr',
  CORPORATIVO: process.env.STRIPE_PRODUCT_CORPORATIVO_LIVE || 'prod_TOO1q6SDg9CGMP'
} as const;

const PRODUCTION_PRICES = {
  BASICO: {
    monthly: process.env.STRIPE_PRICE_BASICO_MONTHLY_LIVE || 'price_1SRbeEL0nsUWmd4XBFJ39Vos',
    annual: process.env.STRIPE_PRICE_BASICO_ANNUAL_LIVE || 'price_1SRbeEL0nsUWmd4XKYm8XgQf',
  },
  PROFESIONAL: {
    monthly: process.env.STRIPE_PRICE_PROFESIONAL_MONTHLY_LIVE || 'price_1SRbeEL0nsUWmd4XeqTWgtqf',
    annual: process.env.STRIPE_PRICE_PROFESIONAL_ANNUAL_LIVE || 'price_1SRbeFL0nsUWmd4X3828tN8a',
  },
  CORPORATIVO: {
    monthly: process.env.STRIPE_PRICE_CORPORATIVO_MONTHLY_LIVE || 'price_1SRbeFL0nsUWmd4XAVO4h9rv',
    annual: process.env.STRIPE_PRICE_CORPORATIVO_ANNUAL_LIVE || 'price_1SRbeGL0nsUWmd4XKgS6jCso',
  }
} as const;

// Functions to get products/prices at RUNTIME (not build time)
// This ensures the correct IDs are used based on the actual Stripe key configured
export const getStripeProductIds = () => {
  return isStripeInLiveMode() ? PRODUCTION_PRODUCTS : TEST_PRODUCTS;
};

export const getStripePriceIds = () => {
  return isStripeInLiveMode() ? PRODUCTION_PRICES : TEST_PRICES;
};

// Dynamic plan mapping that uses the correct product/price IDs based on Stripe mode
export const getStripePlanMapping = () => {
  const products = getStripeProductIds();
  const prices = getStripePriceIds();

  return {
    'BASICO': {
      productId: products.BASICO,
      prices: prices.BASICO,
      limits: { pets: 500, users: 3, whatsappMessages: -1 }
    },
    'PROFESIONAL': {
      productId: products.PROFESIONAL,
      prices: prices.PROFESIONAL,
      limits: { pets: 2000, users: 8, whatsappMessages: -1 }
    },
    'CORPORATIVO': {
      productId: products.CORPORATIVO,
      prices: prices.CORPORATIVO,
      limits: { pets: -1, users: 20, whatsappMessages: -1 }
    }
  };
};

// Legacy exports for backward compatibility
// WARNING: These default to PRODUCTION - use getStripeProductIds()/getStripePriceIds() for runtime detection
export const STRIPE_PRODUCTS = PRODUCTION_PRODUCTS;
export const STRIPE_PRICES = PRODUCTION_PRICES;

// Precios de planes en MXN - Nueva estructura B2B
export const PLAN_PRICES = {
  BASICO: {
    monthly: 599,
    annual: 4788,  // $399/mes x 12 meses
  },
  PROFESIONAL: {
    monthly: 1199,
    annual: 9588,  // $799/mes x 12 meses
  },
  CORPORATIVO: {
    monthly: 5000,
    annual: 60000,  // Placeholder - cotización personalizada
  }
} as const;

// Mapeo de productos/precios para facilitar las operaciones
export const STRIPE_PLAN_MAPPING = {
  'BASICO': {
    productId: STRIPE_PRODUCTS.BASICO,
    prices: STRIPE_PRICES.BASICO,
    limits: { pets: 500, users: 3, whatsappMessages: -1 }
  },
  'PROFESIONAL': {
    productId: STRIPE_PRODUCTS.PROFESIONAL,
    prices: STRIPE_PRICES.PROFESIONAL,
    limits: { pets: 2000, users: 8, whatsappMessages: -1 }
  },
  'CORPORATIVO': {
    productId: STRIPE_PRODUCTS.CORPORATIVO,
    prices: STRIPE_PRICES.CORPORATIVO,
    limits: { pets: -1, users: 20, whatsappMessages: -1 }
  }
} as const;

export { stripe };

// Función para obtener precio por lookup key
export async function getPriceByLookupKey(lookupKey: string): Promise<string | null> {
  try {
    const prices = await stripe.prices.list({
      lookup_keys: [lookupKey],
      expand: ['data.product']
    });
    
    return prices.data[0]?.id || null;
  } catch (error) {
    console.error('Error getting price by lookup key:', error);
    return null;
  }
}

export async function createCheckoutSession({
  tenant,
  priceId,
  userId,
  planKey,
  billingInterval = 'monthly'
}: {
  tenant: Tenant | null;
  priceId: string;
  userId: string;
  planKey?: string;
  billingInterval?: 'monthly' | 'annual';
}) {
  if (!tenant) {
    redirect(`/sign-in?redirect=checkout&priceId=${priceId}`);
  }

  // Obtener o crear cliente
  const customer = await createOrRetrieveCustomer(tenant, userId);

  // Opening Checkout never cancels the plan the clinic already has: the
  // session may be abandoned. Superseded subscriptions are cancelled only
  // after the new one is paid (see cancelSupersededSubscriptions).

  // Resolve active promotion from DB, then what this clinic may still get
  const { promoResult, trialDays, hadTrial } = await resolveCheckoutTrial(
    tenant,
    await resolveCheckoutPromotion(planKey)
  );

  const subscriptionData: StripeSubscriptionData = {
    metadata: {
      tenantId: tenant.id,
      planKey: planKey || 'unknown',
      userId,
      hadLocalTrial: hadTrial ? 'true' : 'false'
    }
  };

  if (trialDays) {
    subscriptionData.trial_period_days = trialDays;
  }
  if (promoResult.type === 'FREE_TRIAL') {
    subscriptionData.metadata.promotionId = promoResult.promotionId;
    subscriptionData.metadata.promotionCode = promoResult.promotionCode;
  }

  // Preparar configuración de la sesión de checkout
  const sessionConfig: StripeCheckoutSessionConfig = {
    customer: customer.id,
    payment_method_types: ['card'],
    line_items: [
      {
        price: priceId,
        quantity: 1
      }
    ],
    mode: 'subscription',
    success_url: `${process.env.NEXT_PUBLIC_BASE_URL}/api/stripe/checkout?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${process.env.NEXT_PUBLIC_BASE_URL}/dashboard`,
    subscription_data: subscriptionData,
    locale: 'es-419',
    metadata: {
      tenantId: tenant.id,
      planKey: planKey || 'unknown',
      userId,
      billingInterval
    }
  };

  // Apply promotion or allow manual promo codes
  if (promoResult.type === 'DISCOUNT') {
    sessionConfig.discounts = [{ coupon: promoResult.discountCoupon }];
  } else if (promoResult.type === 'NONE') {
    sessionConfig.allow_promotion_codes = true;
  }
  // For FREE_TRIAL, no discounts/promo codes needed (trial_period_days handles it)

  // Charge in the tenant's billing currency (undefined for MXN, the base)
  const sessionCurrency = checkoutCurrency(tenant.billingCurrency);
  if (sessionCurrency) {
    sessionConfig.currency = sessionCurrency;
  }

  const session = await stripe.checkout.sessions.create(sessionConfig);

  redirect(session.url!);
}

export async function createCheckoutSessionForAPI({
  tenant,
  priceId,
  userId,
  planKey,
  billingInterval = 'monthly',
  referralCodeId,
  referralPartnerId,
  referralStripeCouponId,
}: {
  tenant: Tenant | null;
  priceId: string;
  userId: string;
  planKey?: string;
  billingInterval?: 'monthly' | 'annual';
  referralCodeId?: string;
  referralPartnerId?: string;
  referralStripeCouponId?: string;
}) {
  if (!tenant) {
    throw new Error('Tenant is required');
  }

  // Obtener o crear cliente
  const customer = await createOrRetrieveCustomer(tenant, userId);

  // Opening Checkout never cancels the plan the clinic already has: the
  // session may be abandoned. Superseded subscriptions are cancelled only
  // after the new one is paid (see cancelSupersededSubscriptions).

  // Resolve active promotion from DB, then what this clinic may still get
  const { promoResult, trialDays, hadTrial } = await resolveCheckoutTrial(
    tenant,
    await resolveCheckoutPromotion(planKey)
  );

  const subscriptionData: StripeSubscriptionData = {
    metadata: {
      tenantId: tenant.id,
      planKey: planKey || 'unknown',
      userId,
      hadLocalTrial: hadTrial ? 'true' : 'false',
      ...(referralCodeId ? { referralCodeId } : {}),
      ...(referralPartnerId ? { referralPartnerId } : {}),
    }
  };

  if (trialDays) {
    subscriptionData.trial_period_days = trialDays;
  }
  if (promoResult.type === 'FREE_TRIAL') {
    subscriptionData.metadata.promotionId = promoResult.promotionId;
    subscriptionData.metadata.promotionCode = promoResult.promotionCode;
  }

  // Preparar configuración de la sesión de checkout
  const sessionConfig: StripeCheckoutSessionConfig = {
    customer: customer.id,
    payment_method_types: ['card'],
    line_items: [
      {
        price: priceId,
        quantity: 1
      }
    ],
    mode: 'subscription',
    success_url: `${process.env.NEXT_PUBLIC_BASE_URL}/api/stripe/checkout?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${process.env.NEXT_PUBLIC_BASE_URL}/dashboard`,
    subscription_data: subscriptionData,
    locale: 'es-419',
    metadata: {
      tenantId: tenant.id,
      planKey: planKey || 'unknown',
      userId,
      billingInterval
    }
  };

  // Apply promotion or referral discount or allow manual promo codes
  if (promoResult.type === 'DISCOUNT') {
    sessionConfig.discounts = [{ coupon: promoResult.discountCoupon }];
  } else if (referralStripeCouponId) {
    // Apply referral discount if no system promotion is active
    sessionConfig.discounts = [{ coupon: referralStripeCouponId }];
  } else if (promoResult.type === 'NONE') {
    sessionConfig.allow_promotion_codes = true;
  }

  // Charge in the tenant's billing currency (undefined for MXN, the base)
  const sessionCurrency = checkoutCurrency(tenant.billingCurrency);
  if (sessionCurrency) {
    sessionConfig.currency = sessionCurrency;
  }

  const session = await stripe.checkout.sessions.create(sessionConfig);

  return session;
}

export async function createCustomerPortalSession(tenant: Tenant) {
  if (!tenant.stripeCustomerId) {
    redirect('/precios');
  }

  // Use dynamic product/price IDs based on Stripe mode (live vs test)
  const products = getStripeProductIds();
  const prices = getStripePriceIds();

  const portalProducts = [
    {
      product: products.BASICO,
      prices: Object.values(prices.BASICO)
    },
    {
      product: products.PROFESIONAL,
      prices: Object.values(prices.PROFESIONAL)
    },
    {
      product: products.CORPORATIVO,
      prices: Object.values(prices.CORPORATIVO)
    }
  ];

  // Always create a fresh configuration to ensure correct product/price IDs
  // for the current Stripe mode (live vs test)
  const configuration = await stripe.billingPortal.configurations.create({
    business_profile: {
      headline: 'Gestiona tu suscripción de Vetify'
    },
    features: {
      subscription_update: {
        enabled: true,
        default_allowed_updates: ['price', 'quantity', 'promotion_code'],
        proration_behavior: 'create_prorations',
        products: portalProducts
      },
      subscription_cancel: {
        enabled: true,
        mode: 'at_period_end',
        cancellation_reason: {
          enabled: true,
          options: [
            'too_expensive',
            'missing_features',
            'switched_service',
            'unused',
            'other'
          ]
        }
      },
      payment_method_update: {
        enabled: true
      }
    }
  });

  // Land on the subscription tab: SubscriptionManager is the component that
  // reacts to `from_portal` (sync from Stripe + refresh). Returning to
  // /dashboard silently skipped that sync because nothing mounted there
  // consumes the flag.
  return stripe.billingPortal.sessions.create({
    customer: tenant.stripeCustomerId,
    return_url: `${process.env.NEXT_PUBLIC_BASE_URL}/dashboard/settings?tab=subscription&from_portal=true`,
    configuration: configuration.id
  });
}

async function createOrRetrieveCustomer(tenant: Tenant, userId: string) {
  try {
    // Si ya tiene un customerId, intentar recuperarlo
    if (tenant.stripeCustomerId) {
      try {
        const existingCustomer = await stripe.customers.retrieve(tenant.stripeCustomerId);
        if (!existingCustomer.deleted) {
          return existingCustomer as Stripe.Customer;
        }
      } catch {
        // Stripe customer not found, will create a new one
      }
    }

    // Buscar usuario para obtener email
    const user = await prisma.user.findUnique({
      where: { id: userId }
    });

    if (!user?.email) {
      throw new Error('No se encontró email del usuario');
    }

    // Buscar clientes existentes por email
    const existingCustomers = await stripe.customers.list({
      email: user.email,
      limit: 1,
    });

    let customer: Stripe.Customer;

    if (existingCustomers.data.length > 0) {
      customer = existingCustomers.data[0];
        } else {
      // Crear nuevo cliente
      const customerName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || 
                          user.name || 
                          user.email.split('@')[0];
      
      customer = await stripe.customers.create({
        email: user.email,
        name: customerName,
        metadata: {
          tenantId: tenant.id,
          userId: userId,
          clinicName: tenant.name || '' // Agregar nombre de la clínica para contexto
        }
      }, {
        // Dedupe concurrent/retried checkout starts: a double-submit within the
        // idempotency window returns the same customer instead of creating two.
        idempotencyKey: `customer-create:${tenant.id}:${userId}`,
      });
    }

    // Actualizar tenant con el customerId
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { stripeCustomerId: customer.id }
    });

    return customer;
  } catch (error) {
    console.error('Error creando/recuperando cliente:', error);
    throw error;
  }
}

export async function handleSubscriptionChange(
  subscription: Stripe.Subscription
): Promise<boolean> {
  const customerId = subscription.customer as string;
  const subscriptionId = subscription.id;

  try {
    const tenant = await prisma.tenant.findUnique({
      where: { stripeCustomerId: customerId }
    });

    if (!tenant) {
      console.error('handleSubscriptionChange: Tenant not found for Stripe customer:', customerId);

      // Try to find tenant by subscription ID in case of race condition
      const tenantBySubscription = await prisma.tenant.findFirst({
        where: { stripeSubscriptionId: subscriptionId }
      });

      if (tenantBySubscription) {
        await prisma.tenant.update({
          where: { id: tenantBySubscription.id },
          data: { stripeCustomerId: customerId }
        });
        // Continue with the found tenant
        return await reconcileTenantSubscription(tenantBySubscription, subscription);
      } else {
        console.error('handleSubscriptionChange: No tenant found for subscription:', subscriptionId);
        return false;
      }
    }

    return await reconcileTenantSubscription(tenant, subscription);
  } catch (error) {
    console.error('handleSubscriptionChange: Error processing subscription change:', error);
    throw error;
  }
}

/**
 * Decide whether a subscription event may change the clinic's state, and
 * which subscription to apply.
 *
 * A clinic that changes plan through Checkout has two subscriptions for a
 * while, and Stripe does not guarantee event order. Only the clinic's current
 * subscription (tenant.stripeSubscriptionId) may downgrade it; another one
 * may only take over when it is live and newer.
 *
 * Returns true for events that are deliberately ignored: they are handled,
 * and the webhook must not report a sync failure or make Stripe retry them.
 */
async function reconcileTenantSubscription(
  tenant: Tenant,
  subscription: Stripe.Subscription
): Promise<boolean> {
  const storedId = tenant.stripeSubscriptionId;
  const isLive = isLiveSubscriptionStatus(subscription.status);

  if (storedId !== subscription.id) {
    if (!isLive) {
      // An old (or never recorded) subscription ending says nothing about the
      // current one. Without this, cancelling the previous plan after an
      // upgrade marked the clinic CANCELED and started its retention clock.
      console.warn(
        `handleSubscriptionChange: ignoring ${subscription.status} event from subscription ` +
          `${subscription.id}; tenant ${tenant.id} is on ${storedId ?? 'no subscription'}`
      );
      return true;
    }

    if (storedId && (await isStoredSubscriptionStillCurrent(storedId, subscription))) {
      // Late event from a subscription older than the live one already stored
      console.warn(
        `handleSubscriptionChange: ignoring stale ${subscription.status} event from subscription ` +
          `${subscription.id}; tenant ${tenant.id} is on newer live subscription ${storedId}`
      );
      return true;
    }

    // First subscription, or a newer one replacing the stored one
    return updateTenantSubscription(tenant, subscription);
  }

  if (!isLive) {
    // The current subscription is ending. If the customer already has another
    // live one (its cancel event arrived before the new one was synced), move
    // the clinic to it instead of cancelling a clinic that is paying.
    const replacement = await findLiveSubscription(subscription);
    if (replacement) {
      console.warn(
        `handleSubscriptionChange: subscription ${subscription.id} is ${subscription.status} but ` +
          `tenant ${tenant.id} has live subscription ${replacement.id}; syncing that one instead`
      );
      return updateTenantSubscription(tenant, replacement);
    }
  }

  return updateTenantSubscription(tenant, subscription);
}

/**
 * True when the stored subscription is still live in Stripe and is not older
 * than the incoming one, i.e. the incoming event must not replace it.
 * Stripe errors other than "no such subscription" propagate so the webhook
 * retries instead of guessing.
 */
async function isStoredSubscriptionStillCurrent(
  storedId: string,
  incoming: Stripe.Subscription
): Promise<boolean> {
  let stored: Stripe.Subscription;
  try {
    stored = await stripe.subscriptions.retrieve(storedId);
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'resource_missing') {
      return false;
    }
    throw error;
  }

  return isLiveSubscriptionStatus(stored.status) && stored.created >= incoming.created;
}

/** Newest live subscription of the same customer, other than `ending`. */
async function findLiveSubscription(
  ending: Stripe.Subscription
): Promise<Stripe.Subscription | null> {
  const subscriptions = await stripe.subscriptions.list({
    customer: ending.customer as string,
    status: 'all',
    limit: 100,
  });

  const live = subscriptions.data
    .filter((sub) => sub.id !== ending.id && isLiveSubscriptionStatus(sub.status))
    .sort((a, b) => b.created - a.created);

  return live[0] ?? null;
}

// Helper function to update tenant subscription data
async function updateTenantSubscription(tenant: Tenant, subscription: Stripe.Subscription): Promise<boolean> {
  const subscriptionId = subscription.id;
  const status = subscription.status;

  if (status === 'active' || status === 'trialing') {
    const plan = subscription.items.data[0]?.plan;
    
    if (!plan) {
      console.error('updateTenantSubscription: No plan found in subscription:', subscriptionId);
      return false;
    }

    // Validate that the product exists in Stripe
    try {
      await stripe.products.retrieve(plan.product as string);
    } catch (error) {
      console.error('updateTenantSubscription: Error retrieving product:', error);
      return false;
    }

    // Map Stripe product ID to our Plan record
    const stripeProductId = plan.product as string;
    let planKey: string | null = null;

    // First, try to find in current product mapping (uses dynamic mapping based on Stripe mode)
    const planMapping = getStripePlanMapping();
    for (const [key, mapping] of Object.entries(planMapping)) {
      if (mapping.productId === stripeProductId) {
        planKey = key;
        break;
      }
    }

    if (!planKey) {
      const errorMsg = `Subscription not activated: No plan mapping found for Stripe product ${stripeProductId}`;
      console.error('updateTenantSubscription:', errorMsg);
      console.error('Available mappings:', Object.keys(planMapping));
      Sentry.captureException(new Error(errorMsg), {
        level: 'fatal',
        tags: { category: 'payments', issue: 'plan_mapping_missing' },
        contexts: {
          subscription: {
            subscriptionId,
            stripeProductId,
            tenantId: tenant.id,
            availableMappings: Object.keys(planMapping),
          },
        },
      });
      return false;
    }

    // Get the Plan record from our database
    const dbPlan = await prisma.plan.findUnique({
      where: { key: planKey }
    });

    if (!dbPlan) {
      const errorMsg = `Subscription not activated: Plan "${planKey}" not found in database`;
      console.error('updateTenantSubscription:', errorMsg);
      Sentry.captureException(new Error(errorMsg), {
        level: 'fatal',
        tags: { category: 'payments', issue: 'plan_not_in_db' },
        contexts: {
          subscription: {
            subscriptionId,
            planKey,
            tenantId: tenant.id,
          },
        },
      });
      return false;
    }
    
    const updateData = {
      stripeSubscriptionId: subscriptionId,
      stripeProductId: stripeProductId,
      planName: dbPlan.name, // Use DB plan name for consistency
      planType: planKey.toUpperCase() as PlanType, // Update planType on subscription changes
      subscriptionStatus: status.toUpperCase() as SubscriptionStatus,
      subscriptionEndsAt: new Date(subscription.current_period_end * 1000),
      isTrialPeriod: status === 'trialing',
      // Keep the trial clock in sync with Stripe: real date during a
      // Stripe-managed trial, cleared once the subscription is paid
      trialEndsAt: subscription.trial_end ? new Date(subscription.trial_end * 1000) : null,
      status: 'ACTIVE' as const, // Activar tenant
      // Reactivation clears any pending retention/deletion clock
      canceledAt: null,
      dataRetentionEndsAt: null,
      retentionWarningSentAt: null,
    };

    // Update tenant and create/update TenantSubscription in a transaction
    await prisma.$transaction(async (tx) => {
      // Update the tenant
      await tx.tenant.update({
        where: { id: tenant.id },
        data: updateData
      });

      // Create or update TenantSubscription
      await tx.tenantSubscription.upsert({
        where: { tenantId: tenant.id },
        create: {
          tenantId: tenant.id,
          planId: dbPlan.id,
          stripeSubscriptionId: subscriptionId,
          status: status.toUpperCase() as SubscriptionStatus,
          currentPeriodStart: new Date(subscription.current_period_start * 1000),
          currentPeriodEnd: new Date(subscription.current_period_end * 1000),
          cancelAtPeriodEnd: subscription.cancel_at_period_end
        },
        update: {
          planId: dbPlan.id, // ✅ This will now update the plan when upgrading
          stripeSubscriptionId: subscriptionId,
          status: status.toUpperCase() as SubscriptionStatus,
          currentPeriodStart: new Date(subscription.current_period_start * 1000),
          currentPeriodEnd: new Date(subscription.current_period_end * 1000),
          cancelAtPeriodEnd: subscription.cancel_at_period_end
        }
      });
    });

    return true;
  } else if (status === 'canceled' || status === 'unpaid' || status === 'past_due') {
    // past_due is dunning, not yet a definitive cancellation — keep retention timer
    // unset so we don't start the 90-day deletion clock for a transient payment failure.
    const triggersRetention = status === 'canceled' || status === 'unpaid';
    const startRetentionClock =
      triggersRetention && tenant.dataRetentionEndsAt === null;

    const now = new Date();
    const updateData = {
      subscriptionStatus: status.toUpperCase() as SubscriptionStatus,
      stripeProductId: status === 'canceled' ? null : (subscription.items.data[0]?.plan?.product as string),
      planName: status === 'canceled' ? null : undefined,
      ...(startRetentionClock && {
        canceledAt: now,
        dataRetentionEndsAt: computeRetentionEndsAt(now),
      }),
    };

    // Update tenant and TenantSubscription status
    await prisma.$transaction(async (tx) => {
      await tx.tenant.update({
        where: { id: tenant.id },
        data: updateData
      });

      // Update TenantSubscription status if it exists
      const existingSubscription = await tx.tenantSubscription.findUnique({
        where: { tenantId: tenant.id }
      });

      if (existingSubscription) {
        await tx.tenantSubscription.update({
          where: { tenantId: tenant.id },
          data: {
            status: status.toUpperCase() as SubscriptionStatus,
            currentPeriodEnd: new Date(subscription.current_period_end * 1000),
            cancelAtPeriodEnd: subscription.cancel_at_period_end
          }
        });
      }
    });

    return true;
  }

  return false;
}

export async function getStripePrices() {
  const prices = await stripe.prices.list({
    expand: ['data.product'],
    active: true,
    type: 'recurring'
  });

  return prices.data.map((price) => ({
    id: price.id,
    productId: typeof price.product === 'string' ? price.product : price.product.id,
    unitAmount: price.unit_amount,
    currency: price.currency,
    interval: price.recurring?.interval,
    intervalCount: price.recurring?.interval_count,
    trialPeriodDays: price.recurring?.trial_period_days
  }));
}

export async function getStripeProducts() {
  const products = await stripe.products.list({
    active: true,
    expand: ['data.default_price']
  });

  return products.data.map((product) => ({
    id: product.id,
    name: product.name,
    description: product.description,
    features: product.metadata.features ? JSON.parse(product.metadata.features) : [],
    metadata: product.metadata, // Incluir metadata completo para filtros
    defaultPriceId: typeof product.default_price === 'string'
      ? product.default_price
      : product.default_price?.id
  }));
}

export async function cancelSubscription(subscriptionId: string) {
  try {
    const subscription = await stripe.subscriptions.cancel(subscriptionId);
    return subscription;
  } catch (error) {
    console.error('Error cancelando suscripción:', error);
    throw error;
  }
}

export async function updateSubscription(subscriptionId: string, priceId: string) {
  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    
    const updatedSubscription = await stripe.subscriptions.update(subscriptionId, {
      items: [{
        id: subscription.items.data[0].id,
        price: priceId,
      }],
      proration_behavior: 'always_invoice',
    });

    return updatedSubscription;
  } catch (error) {
    console.error('Error actualizando suscripción:', error);
    throw error;
  }
}

export async function getSubscriptionDetails(subscriptionId: string) {
  try {
    return stripe.subscriptions.retrieve(subscriptionId);
  } catch (error) {
    console.error('Error recuperando detalles de suscripción:', error);
    throw error;
  }
}

// Función para crear productos en Stripe (para setup inicial)
export async function createStripeProducts() {
  const products = [
    {
      name: 'Plan Gratis',
      description: 'Ideal para veterinarios independientes o consultorios muy pequeños',
      features: [
        'Hasta 50 mascotas',
        '1 usuario',
        'WhatsApp básico: 50 msg/mes',
        'Expedientes básicos',
        'Citas básicas',
        'Soporte comunidad'
      ]
    },
    {
      name: 'Plan Básico',
      description: 'Ideal para clínicas pequeñas o que recién comienzan',
      features: [
        'Hasta 300 mascotas',
        '3 usuarios',
        'WhatsApp ilimitado',
        'Automatización completa',
        'Inventario básico',
        'Expedientes completos',
        'Citas avanzadas',
        'Soporte por email'
      ]
    },
    {
      name: 'Plan Profesional',
      description: 'Perfecto para clínicas establecidas con múltiples veterinarios',
      features: [
        'Hasta 1,000 mascotas',
        '8 usuarios',
        'Todo del plan Básico',
        'Reportes avanzados',
        'Multi-sucursal',
        'Analytics y métricas',
        'Soporte prioritario',
        'Integraciones avanzadas'
      ]
    }
    // Plan empresarial temporalmente desactivado
    // {
    //   name: 'Plan Empresarial',
    //   description: 'Para grandes clínicas veterinarias',
    //   features: [
    //     'Mascotas ilimitadas',
    //     'Todas las funciones del Profesional',
    //     'Multi-sede',
    //     'API personalizada',
    //     'Integración con laboratorios',
    //     'Soporte telefónico 24/7'
    //   ]
    // }
  ];

  const createdProducts = [];

  for (const productData of products) {
    try {
      const product = await stripe.products.create({
        name: productData.name,
        description: productData.description,
        metadata: {
          features: JSON.stringify(productData.features)
        }
      });

      createdProducts.push(product);
    } catch (error) {
      console.error(`❌ Error creando producto ${productData.name}:`, error);
    }
  }

  return createdProducts;
}

// Obtener price ID por clave de plan y intervalo - Nueva estructura B2B
// Uses runtime mode detection so test keys never resolve to live price IDs
export function getPriceIdByPlan(planKey: string, interval: 'monthly' | 'annual'): string | null {
  const planType = planKey.toUpperCase();
  const prices = getStripePriceIds();

  if (planType !== 'BASICO' && planType !== 'PROFESIONAL' && planType !== 'CORPORATIVO') {
    return null;
  }

  return interval === 'annual' ? prices[planType].annual : prices[planType].monthly;
}

// Reverse lookup: resolve a price ID back to its plan key (runtime mode aware)
export function getPlanKeyByPriceId(priceId: string): string | null {
  if (!priceId) return null;
  const prices = getStripePriceIds();
  for (const [planKey, planPrices] of Object.entries(prices)) {
    if (planPrices.monthly === priceId || planPrices.annual === priceId) {
      return planKey;
    }
  }
  return null;
}

// Obtener mapeo de plan B2B
export function getPlanMapping(planKey: string) {
  const planType = planKey.toUpperCase();
  const mapping = getStripePlanMapping();
  return mapping[planType as keyof typeof mapping] || null;
} 