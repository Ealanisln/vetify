/**
 * Where the Meta Pixel may run (#300): public marketing pages and the signup
 * funnel only. Screens that hold clinic or pet-owner data never load it.
 */
import { isMetaPixelRoute } from '@/lib/analytics/pixel-routes';

describe('isMetaPixelRoute', () => {
  it.each([
    '/',
    '/precios',
    '/funcionalidades',
    '/contacto',
    '/acerca',
    '/actualizaciones',
    '/privacidad',
    '/blog',
    '/blog/como-elegir-software',
    '/sign-up',
    '/onboarding',
  ])('allows %s', (pathname) => {
    expect(isMetaPixelRoute(pathname)).toBe(true);
  });

  it.each([
    '/dashboard',
    '/dashboard/customers/new',
    '/dashboard/settings',
    '/admin',
    '/admin/tenants',
    '/invite',
    '/setup',
    '/mi-clinica',
    '/mi-clinica/agendar',
    '/precios-falsos',
    '/ruta-que-no-existe',
  ])('blocks %s', (pathname) => {
    expect(isMetaPixelRoute(pathname)).toBe(false);
  });

  it('blocks a missing pathname', () => {
    expect(isMetaPixelRoute(null)).toBe(false);
    expect(isMetaPixelRoute(undefined)).toBe(false);
  });
});
