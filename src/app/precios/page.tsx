import { headers } from 'next/headers';
import { PricingPageEnhanced } from '../../components/pricing';
import { billingCurrencyForCountry } from '@/lib/currency';
import { generateMetadata as generateSEOMetadata, createPageSEO } from '@/lib/seo';
import { PAGE_METADATA } from '@/lib/seo/config';
import { generatePricingProductSchema } from '@/lib/seo/structured-data';
import { createBreadcrumbsFromPath } from '@/lib/seo/breadcrumbs';
import { generateFAQPageSchema, COMMON_FAQS_ES } from '@/lib/seo/faq-schema';
import { StructuredData } from '@/components/seo/StructuredData';
import { COMPLETE_PLANS } from '@/lib/pricing-config';
import { getSessionHint } from '@/lib/session-hint';
import type { Metadata } from 'next';

/**
 * Generate metadata for the pricing page
 * Includes pricing-specific keywords and Open Graph tags
 */
export async function generateMetadata(): Promise<Metadata> {
  const lang = 'es' as const;
  const pageMetadata = PAGE_METADATA.pricing;
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://vetify.pro';

  const seoConfig = createPageSEO(
    pageMetadata.title[lang],
    pageMetadata.description[lang],
    {
      path: '/precios',
      keywords: [
        ...(pageMetadata.description[lang] ? [] : []),
        'precios veterinaria',
        'planes veterinarios',
        'software veterinario precios',
        'costo sistema veterinario',
        'precio software clínica veterinaria',
        'planes para veterinarias',
        'suscripción veterinaria',
      ],
      lang,
      images: [
        {
          url: `${baseUrl}/api/og?page=pricing`,
          width: 1200,
          height: 630,
          alt: 'Vetify - Planes y Precios',
        },
      ],
    }
  );

  return generateSEOMetadata(seoConfig, lang);
}

export default async function PreciosPage() {
  // Visitantes anónimos ven precios en la moneda de su país (geo IP de
  // Vercel); los autenticados se corrigen client-side a la del tenant.
  const country = (await headers()).get('x-vercel-ip-country');
  // Sin header (localhost, proxies) se conserva el default MXN actual
  const initialBillingCurrency = country ? billingCurrencyForCountry(country) : 'MXN';

  // Sin cookie de sesión la página no pregunta por el usuario
  const hasSession = await getSessionHint();

  // Generate pricing structured data
  const pricingSchema = generatePricingProductSchema([
    {
      name: COMPLETE_PLANS.BASICO.name,
      description: COMPLETE_PLANS.BASICO.description,
      monthlyPrice: COMPLETE_PLANS.BASICO.monthlyPrice,
      yearlyPrice: COMPLETE_PLANS.BASICO.yearlyPrice,
    },
    {
      name: COMPLETE_PLANS.PROFESIONAL.name,
      description: COMPLETE_PLANS.PROFESIONAL.description,
      monthlyPrice: COMPLETE_PLANS.PROFESIONAL.monthlyPrice,
      yearlyPrice: COMPLETE_PLANS.PROFESIONAL.yearlyPrice,
    },
    {
      name: COMPLETE_PLANS.CORPORATIVO.name,
      description: COMPLETE_PLANS.CORPORATIVO.description,
      monthlyPrice: COMPLETE_PLANS.CORPORATIVO.monthlyPrice,
      yearlyPrice: COMPLETE_PLANS.CORPORATIVO.yearlyPrice,
    },
  ], 'es');

  // Generate breadcrumb structured data
  const breadcrumbSchema = createBreadcrumbsFromPath(
    '/precios',
    'Precios y Planes',
    'es'
  );

  // Generate FAQ structured data for pricing FAQs
  const faqSchema = generateFAQPageSchema(COMMON_FAQS_ES.pricing);

  // Página pública - no requiere autenticación
  return (
    <>
      {/* Structured data for SEO */}
      <StructuredData data={[pricingSchema, breadcrumbSchema, faqSchema]} />
      <PricingPageEnhanced
        tenant={null}
        initialBillingCurrency={initialBillingCurrency}
        hasSession={hasSession}
      />
    </>
  );
}