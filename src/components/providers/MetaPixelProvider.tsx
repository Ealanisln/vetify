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
import { loadMetaPixel, trackPageView, wasPixelLoadedByApp } from '@/lib/analytics/meta-pixel';
import { isMetaPixelRoute } from '@/lib/analytics/pixel-routes';
import { isTrackingEnabled } from '@/lib/analytics/privacy';

interface MetaPixelProviderProps {
  children: React.ReactNode;
  /** Injectable for tests; defaults to a full reload of the current URL */
  reloadPage?: () => void;
}

const defaultReloadPage = () => window.location.reload();

const RELOAD_MARKER_KEY = 'vetify:pixel-reload';

/**
 * One-shot guard for the reload below. The marker holds the URL the tab was
 * last reloaded for; a second reload for that URL is refused. It is cleared
 * only when the visitor reaches a page that loads the pixel again, which is a
 * new cycle and not a loop. If the marker cannot be stored, there is no reload.
 */
function claimReloadFor(url: string): boolean {
  try {
    if (window.sessionStorage.getItem(RELOAD_MARKER_KEY) === url) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_MARKER_KEY, url);
    return window.sessionStorage.getItem(RELOAD_MARKER_KEY) === url;
  } catch {
    return false;
  }
}

function releaseReloadMarker(): void {
  try {
    window.sessionStorage.removeItem(RELOAD_MARKER_KEY);
  } catch {
    // Nothing stored, nothing to release
  }
}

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
      // navigation from a page where THIS APP loaded the pixel (a marketing
      // page -> dashboard link), it is still in memory watching clicks and
      // forms. A full reload of the same URL gives a document that never
      // loaded it.
      //
      // Two independent brakes against a reload loop:
      // 1. wasPixelLoadedByApp() is module state: false in every new
      //    document, whatever defines window.fbq (ad blocker, extension).
      // 2. claimReloadFor() refuses a second reload for the same URL.
      if (wasPixelLoadedByApp()) {
        const query = searchParams?.toString();
        if (claimReloadFor(query ? `${pathname}?${query}` : `${pathname}`)) {
          reloadPage();
        }
      }
      return;
    }

    try {
      if (loadMetaPixel()) {
        releaseReloadMarker();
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
