/* eslint-disable @typescript-eslint/no-explicit-any */

// Mock Stripe functions
const mockGetStripeProducts = jest.fn();
const mockGetStripePrices = jest.fn();
const mockGetStripeProductIds = jest.fn();

jest.mock('@/lib/payments/stripe', () => ({
  getStripeProducts: () => mockGetStripeProducts(),
  getStripePrices: () => mockGetStripePrices(),
  getStripeProductIds: () => mockGetStripeProductIds(),
}));

// The route caches the Stripe catalog with unstable_cache, which needs the
// Next.js request context; here it just calls through.
jest.mock('next/cache', () => ({
  unstable_cache: (fn: (...args: any[]) => any) => fn,
}));

// Product IDs as resolved by getStripeProductIds() in each Stripe mode.
const TEST_MODE_PRODUCT_IDS = {
  BASICO: 'prod_TGDXKD2ksDenYm',
  PROFESIONAL: 'prod_TGDXLJxNFGsF9X',
  CORPORATIVO: 'prod_TGDXxUkqhta3cp',
};

const LIVE_MODE_PRODUCT_IDS = {
  BASICO: 'prod_TOO1tpvYblty9Y',
  PROFESIONAL: 'prod_TOO1RsH4C7mQmr',
  CORPORATIVO: 'prod_TOO1q6SDg9CGMP',
};

// Import after mocks
import { GET } from '@/app/api/pricing/route';
import { COMPLETE_PLANS } from '@/lib/pricing-config';

// Test data factories
const createMockStripeProduct = (overrides = {}) => ({
  id: 'prod_TGDXKD2ksDenYm',
  name: 'Plan Básico',
  description: 'Plan básico para clínicas pequeñas',
  features: ['Feature 1', 'Feature 2'],
  metadata: { tier: 'basic' },
  ...overrides,
});

const createMockStripePrice = (overrides = {}) => ({
  id: 'price_123',
  productId: 'prod_TGDXKD2ksDenYm',
  unitAmount: 59900,
  currency: 'mxn',
  interval: 'month',
  intervalCount: 1,
  ...overrides,
});

describe('Pricing API Integration Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStripeProductIds.mockReturnValue(TEST_MODE_PRODUCT_IDS);
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('GET /api/pricing', () => {
    describe('Success Cases', () => {
      it('should return pricing data successfully', async () => {
        const products = [createMockStripeProduct()];
        const prices = [createMockStripePrice()];

        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue(prices);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.success).toBe(true);
        expect(data).toHaveProperty('plans');
        expect(data).toHaveProperty('lastUpdated');
      });

      it('should include product details in response', async () => {
        const products = [
          createMockStripeProduct({
            id: 'prod_TGDXKD2ksDenYm',
            name: 'Plan Básico',
            description: 'Test description',
            features: ['Feat 1', 'Feat 2'],
          }),
        ];
        const prices = [
          createMockStripePrice({
            productId: 'prod_TGDXKD2ksDenYm',
            interval: 'month',
          }),
        ];

        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue(prices);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.plans[0]).toHaveProperty('id', 'prod_TGDXKD2ksDenYm');
        expect(data.plans[0]).toHaveProperty('name', 'Plan Básico');
        expect(data.plans[0]).toHaveProperty('description', 'Test description');
        expect(data.plans[0]).toHaveProperty('features');
      });

      it('should group prices by product with monthly and yearly', async () => {
        const products = [createMockStripeProduct({ id: 'prod_TGDXKD2ksDenYm' })];
        const prices = [
          createMockStripePrice({
            id: 'price_monthly',
            productId: 'prod_TGDXKD2ksDenYm',
            interval: 'month',
            unitAmount: 59900,
          }),
          createMockStripePrice({
            id: 'price_yearly',
            productId: 'prod_TGDXKD2ksDenYm',
            interval: 'year',
            unitAmount: 599000,
          }),
        ];

        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue(prices);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.plans[0].prices).toHaveProperty('monthly');
        expect(data.plans[0].prices).toHaveProperty('yearly');
        expect(data.plans[0].prices.monthly.id).toBe('price_monthly');
        expect(data.plans[0].prices.yearly.id).toBe('price_yearly');
      });

      it('should handle products with only monthly price', async () => {
        const products = [createMockStripeProduct()];
        const prices = [
          createMockStripePrice({ interval: 'month' }),
        ];

        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue(prices);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.plans[0].prices.monthly).not.toBeNull();
        expect(data.plans[0].prices.yearly).toBeNull();
      });

      it('should handle products with only yearly price', async () => {
        const products = [createMockStripeProduct()];
        const prices = [
          createMockStripePrice({ interval: 'year' }),
        ];

        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue(prices);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.plans[0].prices.monthly).toBeNull();
        expect(data.plans[0].prices.yearly).not.toBeNull();
      });
    });

    describe('Product Filtering', () => {
      it('should filter to only valid Vetify products', async () => {
        const products = [
          createMockStripeProduct({ id: 'prod_TGDXKD2ksDenYm', name: 'Plan Básico' }),
          createMockStripeProduct({ id: 'prod_TGDXLJxNFGsF9X', name: 'Plan Profesional' }),
          createMockStripeProduct({ id: 'prod_INVALID', name: 'Invalid Product' }),
        ];
        const prices = [
          createMockStripePrice({ productId: 'prod_TGDXKD2ksDenYm', unitAmount: 59900 }),
          createMockStripePrice({ productId: 'prod_TGDXLJxNFGsF9X', unitAmount: 119900 }),
          createMockStripePrice({ productId: 'prod_INVALID', unitAmount: 999900 }),
        ];

        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue(prices);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.plans).toHaveLength(2);
        expect(data.plans.map((p: any) => p.id)).not.toContain('prod_INVALID');
      });

      // Regression: VALID_PRODUCT_IDS used to be hardcoded to the TEST-mode product
      // IDs, so in live mode the filter matched nothing and the route returned zero
      // plans, silently pushing the pricing page onto its hardcoded fallback.
      it('should filter using live-mode product IDs when Stripe is in live mode', async () => {
        mockGetStripeProductIds.mockReturnValue(LIVE_MODE_PRODUCT_IDS);

        const products = [
          createMockStripeProduct({ id: LIVE_MODE_PRODUCT_IDS.BASICO, name: 'Plan Básico' }),
          createMockStripeProduct({ id: LIVE_MODE_PRODUCT_IDS.PROFESIONAL, name: 'Plan Profesional' }),
          createMockStripeProduct({ id: 'prod_INVALID', name: 'Invalid Product' }),
        ];
        const prices = [
          createMockStripePrice({ productId: LIVE_MODE_PRODUCT_IDS.BASICO, unitAmount: 59900 }),
          createMockStripePrice({ productId: LIVE_MODE_PRODUCT_IDS.PROFESIONAL, unitAmount: 119900 }),
          createMockStripePrice({ productId: 'prod_INVALID', unitAmount: 999900 }),
        ];

        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue(prices);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.plans).toHaveLength(2);
        expect(data.plans.map((p: any) => p.id)).toEqual([
          LIVE_MODE_PRODUCT_IDS.BASICO,
          LIVE_MODE_PRODUCT_IDS.PROFESIONAL,
        ]);
      });

      it('should exclude Corporativo, which is sold as a custom quote', async () => {
        const products = [
          createMockStripeProduct({ id: TEST_MODE_PRODUCT_IDS.BASICO, name: 'Plan Básico' }),
          createMockStripeProduct({ id: TEST_MODE_PRODUCT_IDS.CORPORATIVO, name: 'Plan Corporativo' }),
        ];
        const prices = [
          createMockStripePrice({ productId: TEST_MODE_PRODUCT_IDS.BASICO, unitAmount: 59900 }),
          createMockStripePrice({ productId: TEST_MODE_PRODUCT_IDS.CORPORATIVO, unitAmount: 500000 }),
        ];

        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue(prices);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.plans.map((p: any) => p.id)).toEqual([TEST_MODE_PRODUCT_IDS.BASICO]);
      });

      it('should sort plans by monthly price ascending', async () => {
        const products = [
          createMockStripeProduct({ id: 'prod_TGDXLJxNFGsF9X', name: 'Plan Profesional' }),
          createMockStripeProduct({ id: 'prod_TGDXKD2ksDenYm', name: 'Plan Básico' }),
        ];
        const prices = [
          createMockStripePrice({ productId: 'prod_TGDXLJxNFGsF9X', interval: 'month', unitAmount: 119900 }),
          createMockStripePrice({ productId: 'prod_TGDXKD2ksDenYm', interval: 'month', unitAmount: 59900 }),
        ];

        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue(prices);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.plans[0].prices.monthly.unitAmount).toBe(59900);
        expect(data.plans[1].prices.monthly.unitAmount).toBe(119900);
      });
    });

    describe('Price Structure', () => {
      it('should include all price fields', async () => {
        const products = [createMockStripeProduct()];
        const prices = [
          createMockStripePrice({
            id: 'price_123',
            unitAmount: 59900,
            currency: 'mxn',
            interval: 'month',
            intervalCount: 1,
          }),
        ];

        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue(prices);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        const monthlyPrice = data.plans[0].prices.monthly;
        expect(monthlyPrice).toHaveProperty('id', 'price_123');
        expect(monthlyPrice).toHaveProperty('unitAmount', 59900);
        expect(monthlyPrice).toHaveProperty('currency', 'mxn');
        expect(monthlyPrice).toHaveProperty('interval', 'month');
        expect(monthlyPrice).toHaveProperty('intervalCount', 1);
      });
    });

    describe('Edge Cases', () => {
      it('should return empty plans when no products', async () => {
        mockGetStripeProducts.mockResolvedValue([]);
        mockGetStripePrices.mockResolvedValue([]);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.success).toBe(true);
        expect(data.plans).toEqual([]);
      });

      it('should return empty plans when no matching products', async () => {
        const products = [
          createMockStripeProduct({ id: 'prod_INVALID', name: 'Invalid' }),
        ];
        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue([]);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.plans).toEqual([]);
      });

      it('should handle products without prices', async () => {
        const products = [createMockStripeProduct()];
        mockGetStripeProducts.mockResolvedValue(products);
        mockGetStripePrices.mockResolvedValue([]);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.plans[0].prices.monthly).toBeNull();
        expect(data.plans[0].prices.yearly).toBeNull();
      });

      it('should include lastUpdated timestamp', async () => {
        mockGetStripeProducts.mockResolvedValue([]);
        mockGetStripePrices.mockResolvedValue([]);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.lastUpdated).toBeDefined();
        expect(new Date(data.lastUpdated)).toBeInstanceOf(Date);
      });
    });

    describe('Error Handling', () => {
      it('should return 500 on Stripe products fetch error', async () => {
        mockGetStripeProducts.mockRejectedValue(new Error('Stripe API error'));
        mockGetStripePrices.mockResolvedValue([]);

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(500);
        expect(data.success).toBe(false);
        expect(data.error).toBe('Failed to fetch pricing data');
      });

      it('should return 500 on Stripe prices fetch error', async () => {
        mockGetStripeProducts.mockResolvedValue([]);
        mockGetStripePrices.mockRejectedValue(new Error('Stripe API error'));

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(500);
        expect(data.success).toBe(false);
        expect(data.error).toBe('Failed to fetch pricing data');
      });

      it('should include error details in error response', async () => {
        const errorMessage = 'Rate limit exceeded';
        mockGetStripeProducts.mockRejectedValue(new Error(errorMessage));

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(500);
        expect(data.details).toBe(errorMessage);
      });

      it('should handle non-Error thrown values', async () => {
        mockGetStripeProducts.mockRejectedValue('Unknown error');

        const response = await GET();
        const data = await response.json();

        expect(response.status).toBe(500);
        expect(data.details).toBe('Unknown error');
      });
    });

    // Refs #324: the live Stripe products carry no `features` metadata, so the
    // Básico and Profesional cards rendered without their feature list.
    describe('Plan key and feature fallback (#324)', () => {
      const liveProducts = () => [
        createMockStripeProduct({ id: LIVE_MODE_PRODUCT_IDS.BASICO, name: 'Plan Básico', features: [] }),
        createMockStripeProduct({ id: LIVE_MODE_PRODUCT_IDS.PROFESIONAL, name: 'Plan Profesional', features: [] }),
      ];
      const livePrices = () => [
        createMockStripePrice({ id: 'price_b', productId: LIVE_MODE_PRODUCT_IDS.BASICO, unitAmount: 59900 }),
        createMockStripePrice({ id: 'price_p', productId: LIVE_MODE_PRODUCT_IDS.PROFESIONAL, unitAmount: 119900 }),
      ];

      beforeEach(() => {
        mockGetStripeProductIds.mockReturnValue(LIVE_MODE_PRODUCT_IDS);
        mockGetStripeProducts.mockResolvedValue(liveProducts());
        mockGetStripePrices.mockResolvedValue(livePrices());
      });

      it('falls back to the local feature list when Stripe returns none', async () => {
        const data = await (await GET()).json();

        expect(data.plans).toHaveLength(2);
        expect(data.plans[0].features).toEqual(COMPLETE_PLANS.BASICO.features.map(f => f.name));
        expect(data.plans[1].features).toEqual(COMPLETE_PLANS.PROFESIONAL.features.map(f => f.name));
        expect(data.plans[0].features.length).toBeGreaterThan(0);
      });

      it('keeps the Stripe feature list when the product has one', async () => {
        mockGetStripeProducts.mockResolvedValue([
          createMockStripeProduct({ id: LIVE_MODE_PRODUCT_IDS.BASICO, features: ['Desde Stripe'] }),
        ]);

        const data = await (await GET()).json();

        expect(data.plans[0].features).toEqual(['Desde Stripe']);
      });

      it('returns the plan key so clients do not depend on Stripe product ids', async () => {
        const data = await (await GET()).json();

        expect(data.plans.map((p: any) => p.planKey)).toEqual(['BASICO', 'PROFESIONAL']);
      });
    });

    // Refs #328: every visit to /precios waited on two Stripe list calls.
    describe('Caching (#328)', () => {
      it('lets the CDN cache a successful response', async () => {
        mockGetStripeProducts.mockResolvedValue([createMockStripeProduct()]);
        mockGetStripePrices.mockResolvedValue([createMockStripePrice()]);

        const response = await GET();

        expect(response.headers.get('Cache-Control')).toMatch(/s-maxage=\d+/);
        expect(response.headers.get('Cache-Control')).toMatch(/stale-while-revalidate=\d+/);
      });

      it('does not cache an error response', async () => {
        mockGetStripeProducts.mockRejectedValue(new Error('boom'));
        mockGetStripePrices.mockResolvedValue([]);

        const response = await GET();

        expect(response.status).toBe(500);
        expect(response.headers.get('Cache-Control') ?? '').not.toMatch(/s-maxage/);
      });
    });
  });
});
