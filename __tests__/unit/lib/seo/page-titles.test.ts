/**
 * @jest-environment node
 */
import { generateMetadata, createHomePageSEO, createPageSEO } from '@/lib/seo';
import { SITE_METADATA } from '@/lib/seo/config';
import { metadata as notFoundMetadata } from '@/app/not-found';

// Refs #328
describe('page titles', () => {
  const siteName = SITE_METADATA.siteName.es;

  it('does not repeat the brand on the home page', () => {
    const metadata = generateMetadata(createHomePageSEO('es'), 'es');

    expect(metadata.title).toBe(siteName);
  });

  it('still appends the site name to other pages', () => {
    const metadata = generateMetadata(createPageSEO('Precios', 'Planes', { path: '/precios', lang: 'es' }), 'es');

    expect(metadata.title).toBe(`Precios | ${siteName}`);
  });

  it('titles the 404 page as a page that was not found, not as a clinic', () => {
    expect(notFoundMetadata.title).toBe('Página no encontrada | Vetify');
  });
});
