/**
 * Single source of truth for how a tenant's plan state is DISPLAYED.
 *
 * Before this helper each surface derived its own answer from a different
 * field (dashboard read TenantSubscription.plan.name, settings read
 * tenant.planName, /precios read planKey), so a trial tenant saw
 * "Plan Básico", "Sin plan activo" and "TU PLAN ACTUAL" at the same time.
 */
import { formatInTimeZone } from 'date-fns-tz';
import { es } from 'date-fns/locale';
import { getClinicTimeZone, type ClinicTimeZoneSource } from '../clinic-timezone';

/**
 * A deadline as the clinic reads it on its own calendar, e.g.
 * "24 de diciembre de 2026". Formatting in the clinic's time zone (not the
 * server's or the browser's) keeps the server render and the client render
 * identical and avoids showing the day after the access really ends.
 */
export function formatClinicDeadline(date: Date | string, clinic: ClinicTimeZoneSource | null | undefined): string {
  return formatInTimeZone(new Date(date), getClinicTimeZone(clinic), "d 'de' MMMM 'de' yyyy", { locale: es });
}

export type PlanDisplayState = 'PAID' | 'TRIAL' | 'TRIAL_EXPIRED' | 'NONE';

export interface PlanDisplayInput {
  isTrialPeriod?: boolean | null;
  trialEndsAt?: Date | string | null;
  stripeSubscriptionId?: string | null;
  /** tenant.planName — set when a Stripe subscription is synced */
  planName?: string | null;
  /** tenantSubscription.plan.name — the plan intent (also set during trial) */
  subscriptionPlanName?: string | null;
}

export interface PlanDisplay {
  state: PlanDisplayState;
  label: string;
}

export function getPlanDisplay(input: PlanDisplayInput): PlanDisplay {
  const paidPlanName = input.planName || input.subscriptionPlanName || null;

  if (input.stripeSubscriptionId) {
    return { state: 'PAID', label: paidPlanName || 'Plan activo' };
  }

  if (input.isTrialPeriod) {
    const trialEndsAt = input.trialEndsAt ? new Date(input.trialEndsAt) : null;
    if (trialEndsAt && trialEndsAt < new Date()) {
      return { state: 'TRIAL_EXPIRED', label: 'Prueba expirada' };
    }
    return { state: 'TRIAL', label: 'Prueba gratuita' };
  }

  return { state: 'NONE', label: 'Sin plan' };
}
