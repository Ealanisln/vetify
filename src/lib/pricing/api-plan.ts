/**
 * Helpers to read a plan returned by GET /api/pricing.
 *
 * Stripe product ids differ between test and live mode, so the plan is
 * identified by the `planKey` the API resolves server-side. The id map below
 * only covers the test catalog and stays as a fallback for older responses.
 */

import { COMPLETE_PLANS } from '@/lib/pricing-config';

export interface ApiPlanIdentity {
  id: string;
  planKey?: string | null;
  features?: string[] | null;
}

const TEST_PRODUCT_ID_TO_LOCAL_ID: Record<string, string> = {
  prod_TGDXKD2ksDenYm: 'basico',
  prod_TGDXLJxNFGsF9X: 'profesional',
  prod_TGDXxUkqhta3cp: 'corporativo',
};

/** Local plan id ("basico", "profesional", "corporativo") for an API plan. */
export function resolveLocalPlanId(plan: ApiPlanIdentity): string {
  if (plan.planKey) return plan.planKey.toLowerCase();
  return TEST_PRODUCT_ID_TO_LOCAL_ID[plan.id] || plan.id.toLowerCase();
}

/** Feature names of a local plan, or an empty list if the key is unknown. */
export function getLocalPlanFeatureNames(planKey: string): string[] {
  const localPlan = COMPLETE_PLANS[planKey.toUpperCase() as keyof typeof COMPLETE_PLANS];
  return localPlan ? localPlan.features.map((feature) => feature.name) : [];
}

/** Features sent by the API, or the local list when Stripe has none loaded. */
export function resolvePlanFeatures(plan: ApiPlanIdentity): string[] {
  if (plan.features && plan.features.length > 0) return plan.features;
  return getLocalPlanFeatureNames(resolveLocalPlanId(plan));
}
