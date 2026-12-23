"use client";

import { usePathname } from 'next/navigation';
import Nav from './navbar/Nav';
// import Footer from './footer/Footer';

interface ConditionalLayoutProps {
  children: React.ReactNode;
  /**
   * Server-side hint from the root layout: false when the request has no
   * session cookie. Defaults to true so Nav asks the API as before.
   */
  hasSession?: boolean;
}

// Known Vetify public routes that should show the main navbar
const VETIFY_PUBLIC_ROUTES = [
  '/',
  '/funcionalidades',
  '/precios',
  '/contacto',
  '/privacidad',
  '/sign-in',
  '/sign-up',
  '/blog',
];

/**
 * ConditionalLayout component that conditionally renders navbar and footer
 * based on the current route. Excludes them from dashboard, onboarding,
 * admin routes, and public clinic pages (tenant slugs).
 */
export function ConditionalLayout({ children, hasSession = true }: ConditionalLayoutProps) {
  const pathname = usePathname();

  // Hide navbar on dashboard, onboarding, and admin routes
  const isAppRoute = pathname.startsWith('/dashboard') ||
                     pathname.startsWith('/onboarding') ||
                     pathname.startsWith('/admin');

  // Check if this is a known Vetify public route
  const isVetifyPublicRoute = VETIFY_PUBLIC_ROUTES.includes(pathname) ||
                              pathname.startsWith('/api/') ||
                              pathname.startsWith('/blog');

  // Show navbar only on known Vetify public routes
  // Hide it on app routes and clinic public pages (tenant slugs)
  const shouldShowNav = !isAppRoute && isVetifyPublicRoute;

  return (
    <>
      {shouldShowNav && <Nav hasSession={hasSession} />}
      {children}
      {/* {shouldShowNav && <Footer />} */}
    </>
  );
} 