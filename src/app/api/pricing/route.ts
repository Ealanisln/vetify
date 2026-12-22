import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { getStripePrices, getStripeProducts, getStripeProductIds } from '../../../lib/payments/stripe';
import { getLocalPlanFeatureNames } from '../../../lib/pricing/api-plan';

// The catalog changes a few times a year, and every visit to /precios waited
// on two Stripe list calls. Cache it for a few minutes; a failed fetch throws
// and is not cached.
const CATALOG_REVALIDATE_SECONDS = 300;

const getStripeCatalog = unstable_cache(
  async () => {
    const [products, prices] = await Promise.all([
      getStripeProducts(),
      getStripePrices()
    ]);
    return { products, prices };
  },
  ['pricing-stripe-catalog'],
  { revalidate: CATALOG_REVALIDATE_SECONDS }
);

export async function GET() {
  try {
    // Fetch actual products and prices from Stripe
    const { products, prices } = await getStripeCatalog();

    // Resolved at runtime so the IDs match the Stripe mode the current key targets.
    // Hardcoding them pinned this filter to test mode, which returned zero plans in live.
    const productIds = getStripeProductIds();
    const planKeyByProductId: Record<string, 'BASICO' | 'PROFESIONAL'> = {
      [productIds.BASICO]: 'BASICO',
      [productIds.PROFESIONAL]: 'PROFESIONAL',
    };

    // Group prices by product
    const pricingData = products.map(product => {
      const productPrices = prices.filter(price => price.productId === product.id);
      const planKey = planKeyByProductId[product.id];
      // Stripe only has features when the product carries a `features` metadata
      // entry; the live products do not, so fall back to the local list.
      const features = product.features && product.features.length > 0
        ? product.features
        : (planKey ? getLocalPlanFeatureNames(planKey) : []);
      
      // Separate monthly and yearly prices
      const monthlyPrice = productPrices.find(p => p.interval === 'month');
      const yearlyPrice = productPrices.find(p => p.interval === 'year');

      return {
        id: product.id,
        planKey,
        name: product.name,
        description: product.description,
        features,
        metadata: 'metadata' in product ? (product as {metadata?: Record<string, string>}).metadata : undefined, // Agregamos metadata para filtros
        prices: {
          monthly: monthlyPrice ? {
            id: monthlyPrice.id,
            unitAmount: monthlyPrice.unitAmount,
            currency: monthlyPrice.currency,
            interval: monthlyPrice.interval,
            intervalCount: monthlyPrice.intervalCount
          } : null,
          yearly: yearlyPrice ? {
            id: yearlyPrice.id,
            unitAmount: yearlyPrice.unitAmount,
            currency: yearlyPrice.currency,
            interval: yearlyPrice.interval,
            intervalCount: yearlyPrice.intervalCount
          } : null
        }
      };
    });

    // Filter only the correct Vetify products (basico, profesional)
    // Corporativo se maneja por separado en el frontend como cotización.
    const VALID_PRODUCT_IDS = [productIds.BASICO, productIds.PROFESIONAL];

    const activePlans = pricingData
      .filter(plan => {
        // Only include our 2 valid Vetify subscription products (Corporativo is custom quote)
        return VALID_PRODUCT_IDS.includes(plan.id);
      })
      .sort((a, b) => {
        const aPrice = a.prices.monthly?.unitAmount || 0;
        const bPrice = b.prices.monthly?.unitAmount || 0;
        return aPrice - bPrice;
      });

    return NextResponse.json({
      success: true,
      plans: activePlans,
      lastUpdated: new Date().toISOString()
    }, {
      headers: {
        // Same answer for every visitor, so the CDN can serve it
        'Cache-Control': `public, s-maxage=${CATALOG_REVALIDATE_SECONDS}, stale-while-revalidate=3600`,
      },
    });

  } catch (error) {
    console.error('Error fetching pricing data:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: 'Failed to fetch pricing data',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
} 