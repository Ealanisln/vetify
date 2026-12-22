import { resolveLocalPlanId, resolvePlanFeatures } from '@/lib/pricing/api-plan';
import { COMPLETE_PLANS } from '@/lib/pricing-config';

// Refs #324: live product ids are not in the client-side id map, so the plan
// resolved to "prod_..." and the local feature fallback never matched.
describe('resolveLocalPlanId', () => {
  it('uses the plan key sent by the API', () => {
    expect(resolveLocalPlanId({ id: 'prod_TOO1tpvYblty9Y', planKey: 'BASICO' })).toBe('basico');
    expect(resolveLocalPlanId({ id: 'prod_TOO1RsH4C7mQmr', planKey: 'PROFESIONAL' })).toBe('profesional');
  });

  it('still maps the known test product ids when no plan key is sent', () => {
    expect(resolveLocalPlanId({ id: 'prod_TGDXKD2ksDenYm' })).toBe('basico');
    expect(resolveLocalPlanId({ id: 'prod_TGDXLJxNFGsF9X' })).toBe('profesional');
  });

  it('falls back to the lowercased id for unknown products', () => {
    expect(resolveLocalPlanId({ id: 'Basico' })).toBe('basico');
  });
});

describe('resolvePlanFeatures', () => {
  it('keeps the features the API sends', () => {
    expect(resolvePlanFeatures({ id: 'x', planKey: 'BASICO', features: ['A', 'B'] })).toEqual(['A', 'B']);
  });

  it('uses the local list for a live product without features', () => {
    expect(resolvePlanFeatures({ id: 'prod_TOO1tpvYblty9Y', planKey: 'BASICO', features: [] })).toEqual(
      COMPLETE_PLANS.BASICO.features.map(f => f.name)
    );
    expect(resolvePlanFeatures({ id: 'prod_TOO1RsH4C7mQmr', planKey: 'PROFESIONAL' })).toEqual(
      COMPLETE_PLANS.PROFESIONAL.features.map(f => f.name)
    );
  });

  it('returns an empty list for a plan it does not know', () => {
    expect(resolvePlanFeatures({ id: 'prod_unknown' })).toEqual([]);
  });
});
