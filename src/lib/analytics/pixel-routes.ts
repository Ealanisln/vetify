/**
 * Routes where the Meta Pixel is allowed to run.
 *
 * Allowlist on purpose: the pixel observes clicks and forms on the page it
 * runs in, so it only belongs on Vetify's own marketing pages and on the
 * signup funnel (where the registration and trial conversions fire). The
 * dashboard, the admin area and the clinics' public pages (which collect
 * pet-owner data) never load it, and neither does any route added later
 * unless it is listed here.
 */

const EXACT_ROUTES = new Set([
  '/',
  '/funcionalidades',
  '/precios',
  '/contacto',
  '/acerca',
  '/actualizaciones',
  '/privacidad',
  '/sign-in',
  '/sign-up',
]);

const PREFIX_ROUTES = ['/blog', '/onboarding'];

export function isMetaPixelRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;

  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

  if (EXACT_ROUTES.has(path)) return true;
  return PREFIX_ROUTES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
