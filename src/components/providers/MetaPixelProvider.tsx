/**
 * Meta Pixel Provider
 *
 * Loads the Meta Pixel and tracks page views, on the allowed routes only
 * (marketing pages and the signup funnel, see lib/analytics/pixel-routes.ts).
 * It is the single owner of the pixel: nothing else injects the script or
 * initialises the pixel ID.
 *
 * It should be added to the provider hierarchy in app/providers.tsx
 */

'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import * as Sentry from '@sentry/nextjs';
import { isPixelLoaded, loadMetaPixel, trackPageView } from '@/lib/analytics/meta-pixel';
import { isMetaPixelRoute } from '@/lib/analytics/pixel-routes';
import { isTrackingEnabled } from '@/lib/analytics/privacy';

interface MetaPixelProviderProps {
  children: React.ReactNode;
  /** Injectable for tests; defaults to a full reload of the current URL */
  reloadPage?: () => void;
}

const defaultReloadPage = () => window.location.reload();

export function MetaPixelProvider({
  children,
  reloadPage = defaultReloadPage,
}: MetaPixelProviderProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (!isTrackingEnabled()) {
      return;
    }

    if (!isMetaPixelRoute(pathname)) {
      // A script cannot be unloaded. If the visitor got here by client-side
      // navigation from a page that loaded the pixel (onboarding -> dashboard),
      // it is still in memory watching clicks and forms. A full reload of the
      // same URL gives a document that never loaded it; it happens at most
      // once, because the reloaded page has no pixel.
      if (isPixelLoaded()) {
        reloadPage();
      }
      return;
    }

    try {
      if (loadMetaPixel()) {
        trackPageView();
      }
    } catch (error) {
      // Log error but don't crash the app if the pixel fails
      console.error('[Meta Pixel] Page view tracking error:', error);
      Sentry.captureException(error, {
        tags: { category: 'meta_pixel', operation: 'page_view' },
        contexts: { route: { pathname, searchParams: searchParams?.toString() } }
      });
    }
  }, [pathname, searchParams, reloadPage]);

  // This provider doesn't render anything visual, just returns children
  return <>{children}</>;
}
