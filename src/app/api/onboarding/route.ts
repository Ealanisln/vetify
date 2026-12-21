import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserWithOptionalTenant } from '../../../lib/auth';
import { createTenantWithDefaults, isSlugAvailable, generateUniqueSlug } from '../../../lib/tenant';
import { notifyNewUserRegistration } from '../../../lib/email/admin-notifications';
import { sendTrialWelcomeEmail } from '../../../lib/email/trial-lifecycle';
import { runAfterResponse } from '../../../lib/after-response';
import { getActivePromotionFromDB } from '../../../lib/pricing-config';
import { resolveReferralCode, createConversion } from '../../../lib/referrals/queries';
import { z } from 'zod';
import { isStaffAccessDeniedError, staffAccessDeniedResponse } from '@/lib/staff-access';

const onboardingSchema = z.object({
  // El plan ya no se elige en el onboarding: entra con Profesional en trial
  // y lo elige después (fin de trial / Configuración → suscripción).
  planKey: z.enum(['BASICO', 'PROFESIONAL', 'CORPORATIVO']).optional().default('PROFESIONAL'),
  billingInterval: z.enum(['monthly', 'yearly']).optional().default('monthly'),
  clinicName: z.string()
    .trim()
    .min(1, 'El nombre de la clínica es requerido')
    .max(100, 'El nombre de la clínica no puede pasar de 100 caracteres'),
  slug: z.string()
    .min(1, 'El slug es requerido')
    .regex(/^[a-z0-9-]+$/, 'El slug solo puede contener letras minúsculas, números y guiones')
    .regex(/[a-z0-9]/, 'El slug debe tener al menos una letra o un número'),
  countryCode: z.string()
    .length(2, 'El país debe ser un código ISO de 2 letras')
    .transform(value => value.toUpperCase())
    .optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  referralCode: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const { user } = await getAuthenticatedUserWithOptionalTenant();
    
    // Check if user exists and already has a tenant
    if (!user) {
      return NextResponse.json(
        { message: 'Usuario no autenticado' },
        { status: 401 }
      );
    }
    
    if (user.tenant) {
      return NextResponse.json(
        { message: 'El usuario ya tiene una clínica configurada' },
        { status: 400 }
      );
    }

    const body = await request.json();
    const validatedData = onboardingSchema.parse(body);

    // Resolver el slug de forma segura: si está ocupado (o hay una carrera),
    // se auto-genera uno único con sufijo en vez de rechazar el alta.
    const slug = (await isSlugAvailable(validatedData.slug))
      ? validatedData.slug
      : await generateUniqueSlug(validatedData.slug);

    // Check for active FREE_TRIAL promotion to extend trial period
    const promotion = await getActivePromotionFromDB();
    const promoTrialDays = promotion?.promotionType === 'FREE_TRIAL' && promotion.trialDays
      ? promotion.trialDays
      : undefined;

    // Create tenant with selected plan
    const result = await createTenantWithDefaults({
      name: validatedData.clinicName,
      slug,
      userId: user.id,
      planKey: validatedData.planKey,
      billingInterval: validatedData.billingInterval,
      countryCode: validatedData.countryCode,
      phone: validatedData.phone,
      address: validatedData.address,
      trialDays: promoTrialDays,
    });

    // Track referral attribution if a referral code was provided
    if (validatedData.referralCode) {
      try {
        const referral = await resolveReferralCode(validatedData.referralCode);
        if (referral) {
          await createConversion({
            partnerId: referral.partner.id,
            codeId: referral.id,
            tenantId: result.tenant.id,
          });
          console.log(`[ONBOARDING] Referral tracked: code=${referral.code}, partner=${referral.partner.name}, tenant=${result.tenant.id}`);
        }
      } catch (refError) {
        console.error('[ONBOARDING] Error tracking referral (non-blocking):', refError);
      }
    }

    // Admin signup alert and day-0 welcome email run after the response so
    // they don't delay onboarding (the daily cron also catches up the welcome)
    const notification = {
      userName: user.given_name && user.family_name
        ? `${user.given_name} ${user.family_name}`
        : user.email || 'Usuario',
      userEmail: user.email || '',
      tenantId: result.tenant.id,
      tenantName: result.tenant.name,
      tenantSlug: result.tenant.slug,
      planType: 'TRIAL' as const, // New registrations start with trial
      trialEndsAt: result.tenant.trialEndsAt ?? undefined,
    };
    runAfterResponse(
      () => notifyNewUserRegistration(notification),
      '[ONBOARDING] Failed to send admin notification:'
    );
    runAfterResponse(
      () => sendTrialWelcomeEmail(result.tenant.id),
      '[ONBOARDING] Failed to send trial welcome email:'
    );

    return NextResponse.json({
      message: 'Clínica creada exitosamente',
      tenant: result.tenant,
    }, { status: 201 });

  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    console.error('Onboarding error:', error);
    
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { message: 'Datos inválidos', errors: error.errors },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { message: 'Error interno del servidor' },
      { status: 500 }
    );
  }
} 