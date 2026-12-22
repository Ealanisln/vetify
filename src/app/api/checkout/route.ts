import { NextRequest, NextResponse } from 'next/server';
import { createCheckoutSessionForAPI, getPriceByLookupKey, getPlanKeyByPriceId } from '../../../lib/payments/stripe';
import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { prisma } from '../../../lib/prisma';
import { findOrCreateUser } from '../../../lib/db/queries/users';
import { staffAccessDeniedResponse } from '../../../lib/staff-access';
import { getStripePriceIdForPlan } from '../../../lib/pricing-config';
import { resolveReferralCode } from '../../../lib/referrals/queries';

/**
 * Clients name the yearly interval differently (/precios sends 'annual').
 * Normalize at the boundary so the price lookup always gets 'monthly' | 'yearly'.
 */
function normalizeBillingInterval(value: unknown): 'monthly' | 'yearly' | null {
  if (value === undefined || value === null || value === 'monthly') return 'monthly';
  if (value === 'annual' || value === 'yearly') return 'yearly';
  return null;
}

export async function POST(request: NextRequest) {
  try {
    const { priceId, planKey, billingInterval: rawBillingInterval, referralCode } = await request.json();

    const billingInterval = normalizeBillingInterval(rawBillingInterval);
    if (!billingInterval) {
      return NextResponse.json(
        { error: 'Intervalo de facturación inválido. Usa mensual o anual.' },
        { status: 400 }
      );
    }

    // Resolve price ID - either from direct priceId or from planKey
    let actualPriceId = priceId;

    // If planKey is provided but no priceId, resolve it on the server
    // This is the secure way - client sends planKey, server determines correct price ID
    if (!actualPriceId && planKey) {
      // Map plan keys to plan names for the helper function
      const planNameMap: Record<string, string> = {
        'BASICO': 'Plan Básico',
        'PROFESIONAL': 'Plan Profesional',
        'CORPORATIVO': 'Plan Corporativo'
      };
      const planName = planNameMap[planKey.toUpperCase()] || planKey;
      actualPriceId = getStripePriceIdForPlan(planName, billingInterval);
    }

    // Si priceId es un lookup key, convertirlo a price ID real
    if (actualPriceId && !actualPriceId.startsWith('price_')) {
      actualPriceId = await getPriceByLookupKey(actualPriceId);
      if (!actualPriceId) {
        return NextResponse.json({ error: 'Invalid price identifier' }, { status: 400 });
      }
    }

    if (!actualPriceId) {
      return NextResponse.json({ error: 'Price ID or Plan Key is required' }, { status: 400 });
    }

    // Verificar autenticación
    const { getUser } = getKindeServerSession();
    const kindeUser = await getUser();

    if (!kindeUser) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }

    // Use centralized findOrCreateUser function to handle concurrent requests
    let user;
    try {
      user = await findOrCreateUser({
        id: kindeUser.id,
        email: kindeUser.email || '',
        firstName: kindeUser.given_name,
        lastName: kindeUser.family_name,
        name: `${kindeUser.given_name || ''} ${kindeUser.family_name || ''}`.trim() || kindeUser.email?.split('@')[0],
      });
    } catch (error) {
      console.error('Error syncing user:', error);
      return NextResponse.json({ error: 'Error syncing user' }, { status: 500 });
    }

    // Deactivated or removed staff cannot buy or change the clinic's plan
    if (user.clinicAccess?.denied) {
      return staffAccessDeniedResponse();
    }

    // Buscar tenant del usuario
    const tenant = await prisma.tenant.findFirst({
      where: {
        users: {
          some: {
            id: user.id
          }
        }
      }
    });

    // Si no tiene tenant, redirigir al onboarding
    if (!tenant) {
      return NextResponse.json({
        error: 'Onboarding required',
        redirectUrl: '/onboarding'
      }, { status: 400 });
    }

    // Verificar variables de entorno de Stripe (flexible for Vercel configuration)
    // Check for both _LIVE and non-LIVE keys to support different Vercel setups
    const stripeKeyPresent = !!(
      process.env.STRIPE_SECRET_KEY_LIVE ||
      process.env.STRIPE_SECRET_KEY
    );

    if (!stripeKeyPresent) {
      return NextResponse.json({
        error: 'Stripe not configured',
        details: 'Missing STRIPE_SECRET_KEY_LIVE or STRIPE_SECRET_KEY environment variable'
      }, { status: 500 });
    }

    // Resolve referral code if provided
    let referralCodeId: string | undefined;
    let referralPartnerId: string | undefined;
    let referralStripeCouponId: string | undefined;
    if (referralCode) {
      try {
        const resolved = await resolveReferralCode(referralCode);
        if (resolved) {
          referralCodeId = resolved.id;
          referralPartnerId = resolved.partner.id;
          referralStripeCouponId = resolved.stripeCouponId || undefined;
        }
      } catch (refError) {
        console.error('[CHECKOUT] Error resolving referral code:', refError);
      }
    }

    // Crear sesión de checkout
    // planKey travels in Stripe metadata — resolve it from the price when the
    // client only sent a priceId so sessions never carry planKey: "unknown"
    const resolvedPlanKey =
      (planKey && planKey.toUpperCase()) || getPlanKeyByPriceId(actualPriceId) || undefined;

    const session = await createCheckoutSessionForAPI({
      tenant,
      priceId: actualPriceId,
      userId: user.id,
      planKey: resolvedPlanKey,
      billingInterval: billingInterval === 'yearly' ? 'annual' : 'monthly',
      referralCodeId,
      referralPartnerId,
      referralStripeCouponId,
    });

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error('Checkout error:', error);

    return NextResponse.json(
      {
        error: 'Failed to create checkout session',
        details: (error as Error)?.message || 'Unknown error',
        type: error && typeof error === 'object' && 'type' in error ? (error as { type?: string }).type : 'unknown'
      },
      { status: 500 }
    );
  }
} 