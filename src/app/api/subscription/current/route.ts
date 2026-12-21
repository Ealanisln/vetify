import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { NextResponse } from "next/server";
import { findUserById } from '@/lib/db/queries/users';
import { staffAccessDeniedResponse } from '@/lib/staff-access';

export async function GET() {
  const { getUser } = getKindeServerSession();
  const kindeUser = await getUser();

  if (!kindeUser) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  try {
    // Find user with tenant information through Staff relationship
    const user = await findUserById(kindeUser.id);

    if (user?.clinicAccess?.denied) {
      return staffAccessDeniedResponse();
    }

    if (!user || !user.tenant) {
      return NextResponse.json({
        hasSubscription: false,
        subscriptionStatus: null,
        planName: null,
        error: "No tenant found"
      });
    }

    const tenant = user.tenant;

    // Si no hay planName en tenant, intentar obtenerlo de la suscripción
    const effectivePlanName = tenant.planName || tenant.tenantSubscription?.plan?.name || null;
    
    // Determine if user has an active subscription
    const hasActiveSubscription = !!(
      tenant.stripeSubscriptionId && 
      tenant.subscriptionStatus && 
      ['ACTIVE', 'TRIALING'].includes(tenant.subscriptionStatus)
    );

    // Calculate trial status
    const isInTrial = tenant.isTrialPeriod && tenant.subscriptionStatus === 'TRIALING';
    
    // Calculate days remaining for trial or subscription
    let daysRemaining = null;
    if (tenant.subscriptionEndsAt) {
      const now = new Date();
      const endDate = new Date(tenant.subscriptionEndsAt);
      const diffTime = endDate.getTime() - now.getTime();
      daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    }

    const subscriptionInfo = {
      hasSubscription: hasActiveSubscription,
      subscriptionStatus: tenant.subscriptionStatus,
      planName: effectivePlanName,
      isTrialPeriod: tenant.isTrialPeriod,
      isInTrial,
      subscriptionEndsAt: tenant.subscriptionEndsAt,
      daysRemaining,
      stripeSubscriptionId: tenant.stripeSubscriptionId,
      stripeProductId: tenant.stripeProductId,
      tenantStatus: tenant.status,
      billingCurrency: tenant.billingCurrency,
      lastUpdated: tenant.updatedAt,
      // Agregar información de la suscripción si existe
      planKey: tenant.tenantSubscription?.plan?.key || null
    };

    return NextResponse.json(subscriptionInfo);
  } catch (error) {
    console.error('Error fetching subscription status:', error);
    return NextResponse.json(
      { 
        error: 'Failed to fetch subscription status',
        hasSubscription: false,
        subscriptionStatus: null,
        planName: null
      },
      { status: 500 }
    );
  }
}
