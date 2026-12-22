/**
 * Meta (Facebook) Pixel Core Utilities
 *
 * This module provides core functionality for initializing and interacting
 * with the Meta Pixel. It handles pixel initialization, page view tracking,
 * and provides utilities for event tracking.
 *
 * @see https://developers.facebook.com/docs/meta-pixel
 */

'use client';

import * as Sentry from '@sentry/nextjs';
import type { MetaPixelEvent } from './types';
import { logTrackingEvent, isTrackingEnabled } from './privacy';
import { isMetaPixelRoute } from './pixel-routes';

/**
 * Check if Meta Pixel is loaded and available
 * @returns Whether fbq is available on window
 */
export function isPixelLoaded(): boolean {
  return typeof window !== 'undefined' && typeof window.fbq === 'function';
}

/**
 * Get the Meta Pixel ID from environment variables
 * @returns Pixel ID or null if not configured
 */
export function getPixelId(): string | null {
  return process.env.NEXT_PUBLIC_META_PIXEL_ID || null;
}

const FBEVENTS_SRC = 'https://connect.facebook.net/en_US/fbevents.js';

/**
 * Whether loadMetaPixel() injected the pixel in THIS document. Module state,
 * so it starts false on every page load. `window.fbq` alone proves nothing:
 * ad blockers and extensions define their own stub.
 */
let loadedByApp = false;

export function wasPixelLoadedByApp(): boolean {
  return loadedByApp && isPixelLoaded();
}

/** fbevents.js has replaced the queueing stub, so events go out when fired. */
function isPixelLibraryRunning(): boolean {
  if (!wasPixelLoadedByApp()) return false;
  const fbq = window.fbq as unknown as { callMethod?: unknown };
  return typeof fbq.callMethod === 'function';
}

/** Test-only: module state does not reset between tests of one file. */
export function __resetPixelStateForTests(): void {
  loadedByApp = false;
}

/**
 * Load the Meta Pixel and initialise the pixel ID, once per document.
 *
 * This is the only place that injects fbevents.js and calls
 * fbq('init'). It used to happen twice (an inline script in the root layout
 * plus the provider), which made Meta report "Duplicate Pixel ID". Calling it
 * again is a no-op, and it refuses to load outside the allowed routes
 * (see pixel-routes.ts).
 *
 * @returns Whether the pixel is available after the call
 */
export function loadMetaPixel(): boolean {
  if (typeof window === 'undefined' || !isTrackingEnabled()) {
    return false;
  }

  if (!isMetaPixelRoute(window.location.pathname)) {
    return false;
  }

  // Already loaded and initialised in this document
  if (wasPixelLoadedByApp()) {
    return true;
  }

  // An fbq we did not create (ad blocker stub, extension): leave it alone.
  // Initialising our ID on it or sending it events is not ours to do.
  if (isPixelLoaded()) {
    return false;
  }

  const pixelId = getPixelId();

  if (!pixelId) {
    if (process.env.NODE_ENV === 'development') {
      console.warn(
        '[Meta Pixel] Pixel ID not configured. Set NEXT_PUBLIC_META_PIXEL_ID environment variable.'
      );
    }
    return false;
  }

  try {
    // Meta's standard bootstrap: a queueing stub that fbevents.js replaces
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fbq: any = function (...args: unknown[]) {
      if (fbq.callMethod) {
        fbq.callMethod(...args);
      } else {
        fbq.queue.push(args);
      }
    };
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    window.fbq = fbq;
    if (!window._fbq) window._fbq = fbq;

    const script = document.createElement('script');
    script.async = true;
    script.src = FBEVENTS_SRC;
    const firstScript = document.getElementsByTagName('script')[0];
    if (firstScript?.parentNode) {
      firstScript.parentNode.insertBefore(script, firstScript);
    } else {
      document.head.appendChild(script);
    }

    loadedByApp = true;
    window.fbq?.('init', pixelId);

    if (process.env.NODE_ENV === 'development') {
      console.log(`[Meta Pixel] Initialized with ID: ${pixelId}`);
    }

    return true;
  } catch (error) {
    console.error('[Meta Pixel] Initialization error:', error);
    Sentry.captureException(error, {
      tags: { category: 'meta_pixel', operation: 'init' },
      contexts: { meta_pixel: { pixelId } }
    });
    return false;
  }
}

/**
 * @deprecated Use loadMetaPixel(). Kept as an alias so no caller can
 * initialise the pixel ID a second time.
 */
export function initMetaPixel(): boolean {
  return loadMetaPixel();
}

/**
 * Events are only sent from the allowed routes, even if the pixel script is
 * still in memory after a client-side navigation into the app.
 */
function isOnPixelRoute(): boolean {
  return typeof window !== 'undefined' && isMetaPixelRoute(window.location.pathname);
}

/**
 * Track a standard Meta Pixel event
 *
 * @param eventName - Standard event name (e.g., 'PageView', 'Purchase')
 * @param params - Optional event parameters
 */
export function trackEvent(
  eventName: MetaPixelEvent,
  params?: Record<string, unknown>
): void {
  if (!isTrackingEnabled()) {
    logTrackingEvent(eventName, params);
    return;
  }

  if (!isOnPixelRoute()) {
    return;
  }

  if (!isPixelLoaded()) {
    if (process.env.NODE_ENV === 'development') {
      console.warn(
        `[Meta Pixel] Cannot track event "${eventName}" - pixel not loaded`
      );
    }
    return;
  }

  try {
    window.fbq?.('track', eventName, params);
    logTrackingEvent(eventName, params);
  } catch (error) {
    console.error(`[Meta Pixel] Error tracking event "${eventName}":`, error);
    Sentry.captureException(error, {
      tags: { category: 'meta_pixel', operation: 'track_event', event_name: eventName },
      contexts: { meta_pixel: { event: eventName, params } }
    });
  }
}

/**
 * Track a custom event (non-standard event)
 *
 * @param eventName - Custom event name
 * @param params - Optional event parameters
 */
export function trackCustomEvent(
  eventName: string,
  params?: Record<string, unknown>
): void {
  if (!isTrackingEnabled()) {
    logTrackingEvent(`Custom: ${eventName}`, params);
    return;
  }

  if (!isOnPixelRoute()) {
    return;
  }

  if (!isPixelLoaded()) {
    if (process.env.NODE_ENV === 'development') {
      console.warn(
        `[Meta Pixel] Cannot track custom event "${eventName}" - pixel not loaded`
      );
    }
    return;
  }

  try {
    window.fbq?.('trackCustom', eventName, params);
    logTrackingEvent(`Custom: ${eventName}`, params);
  } catch (error) {
    console.error(
      `[Meta Pixel] Error tracking custom event "${eventName}":`,
      error
    );
    Sentry.captureException(error, {
      tags: { category: 'meta_pixel', operation: 'track_custom_event', event_name: eventName },
      contexts: { meta_pixel: { event: eventName, params } }
    });
  }
}

/**
 * Track a page view
 * Automatically called by MetaPixelProvider on route changes
 */
export function trackPageView(): void {
  trackEvent('PageView');
}

/**
 * Wait for pixel to load with timeout
 * Useful for ensuring pixel is loaded before tracking critical events
 *
 * @param timeoutMs - Maximum time to wait in milliseconds (default: 3000)
 * @returns Promise that resolves when pixel is loaded or timeout is reached
 */
export function waitForPixelLoad(timeoutMs: number = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    // If already loaded, resolve immediately
    if (isPixelLoaded()) {
      resolve(true);
      return;
    }

    const startTime = Date.now();
    const checkInterval = 100; // Check every 100ms

    const interval = setInterval(() => {
      if (isPixelLoaded()) {
        clearInterval(interval);
        resolve(true);
        return;
      }

      // Timeout reached
      if (Date.now() - startTime >= timeoutMs) {
        clearInterval(interval);
        if (process.env.NODE_ENV === 'development') {
          console.warn('[Meta Pixel] Timeout waiting for pixel to load');
        }
        resolve(false);
      }
    }, checkInterval);
  });
}

/**
 * Get pixel status information
 * Useful for debugging
 *
 * @returns Object with pixel status information
 */
export function getPixelStatus(): {
  isLoaded: boolean;
  pixelId: string | null;
  isTrackingEnabled: boolean;
} {
  return {
    isLoaded: isPixelLoaded(),
    pixelId: getPixelId(),
    isTrackingEnabled: isTrackingEnabled(),
  };
}

const PIXEL_ENDPOINT = 'https://www.facebook.com/tr';

export type PixelEventsResult = 'sent' | 'timeout' | 'not-loaded';

/**
 * Wait until the browser has finished the requests that carry the given
 * events to Meta, so the page can be left without cutting them.
 *
 * fbq() has no callback and no promise. What the browser does expose is the
 * Resource Timing entry of each request once it has finished, including
 * cross-origin images, fetches and beacons. This watches those entries for
 * the pixel endpoint and resolves:
 * - 'sent' when a finished request was seen for every event. A request whose
 *   URL names another event does not count; one without an event name in the
 *   URL (parameters sent in a POST body) counts as one event.
 * - 'timeout' after `timeoutMs`, so a blocked or slow request never traps
 *   the user on the page.
 * - 'not-loaded' at once when this app's pixel library is not running
 *   (tracking disabled, script blocked or still loading): nothing would be
 *   sent, so there is nothing to wait for.
 *
 * Call it BEFORE firing the events and await it after: a request that
 * finishes before the watcher exists would be missed.
 */
export function watchPixelEvents(
  eventNames: string[],
  timeoutMs: number = 1500
): Promise<PixelEventsResult> {
  if (typeof window === 'undefined' || !isPixelLibraryRunning()) {
    return Promise.resolve('not-loaded');
  }

  return new Promise((resolve) => {
    const pending = [...eventNames];
    let observer: PerformanceObserver | null = null;
    let settled = false;

    const finish = (result: PixelEventsResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      observer?.disconnect();
      resolve(result);
    };

    const timer = setTimeout(() => finish('timeout'), timeoutMs);

    const account = (url: string) => {
      if (url !== PIXEL_ENDPOINT && !url.startsWith(`${PIXEL_ENDPOINT}/`) && !url.startsWith(`${PIXEL_ENDPOINT}?`)) {
        return;
      }

      let eventName: string | null = null;
      try {
        eventName = new URL(url).searchParams.get('ev');
      } catch {
        return;
      }

      // Named: must be one we wait for. Unnamed (POST body): any one of them.
      const index = eventName === null ? 0 : pending.indexOf(eventName);
      if (index === -1) return;
      pending.splice(index, 1);

      if (pending.length === 0) finish('sent');
    };

    try {
      observer = new PerformanceObserver((list) => {
        list.getEntries().forEach((entry) => account(entry.name));
      });
      observer.observe({ type: 'resource', buffered: false });
    } catch {
      // No Resource Timing here: the timeout above is the only signal left
      observer = null;
    }
  });
}
