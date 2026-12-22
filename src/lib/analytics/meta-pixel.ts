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
  if (isPixelLoaded()) {
    return true;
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
