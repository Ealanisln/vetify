/**
 * Meta Pixel loader (#300): the pixel ID is initialised exactly once, however
 * many times the loader runs.
 */
import {
  loadMetaPixel,
  initMetaPixel,
  trackEvent,
  wasPixelLoadedByApp,
  watchPixelEvents,
  __resetPixelStateForTests,
} from '@/lib/analytics/meta-pixel';

jest.mock('@/lib/analytics/privacy', () => ({
  isTrackingEnabled: () => true,
  logTrackingEvent: jest.fn(),
}));

const PIXEL_ID = '1234567890';

const initCalls = () =>
  ((window.fbq as unknown as { queue: unknown[][] }).queue || []).filter(
    (args) => args[0] === 'init'
  );

describe('loadMetaPixel', () => {
  const originalPixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_META_PIXEL_ID = PIXEL_ID;
    __resetPixelStateForTests();
    delete window.fbq;
    delete window._fbq;
    document.head.innerHTML = '<script></script>';
    window.history.pushState({}, '', '/precios');
  });

  afterAll(() => {
    process.env.NEXT_PUBLIC_META_PIXEL_ID = originalPixelId;
  });

  it('injects fbevents.js and initialises the pixel ID', () => {
    expect(loadMetaPixel()).toBe(true);

    expect(
      document.querySelectorAll('script[src="https://connect.facebook.net/en_US/fbevents.js"]')
    ).toHaveLength(1);
    expect(initCalls()).toHaveLength(1);
    expect(Array.from(initCalls()[0])).toEqual(['init', PIXEL_ID]);
  });

  it('never initialises the same pixel ID twice', () => {
    loadMetaPixel();
    loadMetaPixel();
    initMetaPixel();

    expect(initCalls()).toHaveLength(1);
    expect(
      document.querySelectorAll('script[src="https://connect.facebook.net/en_US/fbevents.js"]')
    ).toHaveLength(1);
  });

  it('does nothing without a pixel ID', () => {
    delete process.env.NEXT_PUBLIC_META_PIXEL_ID;

    expect(loadMetaPixel()).toBe(false);
    expect(window.fbq).toBeUndefined();
  });

  it('does not load on a screen outside the allowed routes', () => {
    window.history.pushState({}, '', '/dashboard/customers/new');

    expect(loadMetaPixel()).toBe(false);
    expect(window.fbq).toBeUndefined();
  });
});

describe('trackEvent', () => {
  beforeEach(() => {
    window.fbq = jest.fn() as unknown as typeof window.fbq;
  });

  it('sends the event on an allowed route', () => {
    window.history.pushState({}, '', '/precios');

    trackEvent('ViewContent', { content_name: 'Precios' });

    expect(window.fbq).toHaveBeenCalledWith('track', 'ViewContent', { content_name: 'Precios' });
  });

  it('sends nothing from the dashboard even if the pixel is still in memory', () => {
    window.history.pushState({}, '', '/dashboard/customers/new');

    trackEvent('PageView');

    expect(window.fbq).not.toHaveBeenCalled();
  });
});

describe('wasPixelLoadedByApp', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_META_PIXEL_ID = PIXEL_ID;
    __resetPixelStateForTests();
    delete window.fbq;
    delete window._fbq;
    document.head.innerHTML = '<script></script>';
    window.history.pushState({}, '', '/precios');
  });

  it('is false until this app loads the pixel, then true', () => {
    expect(wasPixelLoadedByApp()).toBe(false);

    loadMetaPixel();

    expect(wasPixelLoadedByApp()).toBe(true);
  });

  it('stays false for an fbq that something else defined, and the app leaves it alone', () => {
    const foreign = jest.fn();
    window.fbq = foreign as unknown as typeof window.fbq;

    expect(loadMetaPixel()).toBe(false);

    expect(wasPixelLoadedByApp()).toBe(false);
    expect(foreign).not.toHaveBeenCalled();
    expect(document.querySelectorAll('script[src*="fbevents.js"]')).toHaveLength(0);
  });
});

describe('watchPixelEvents', () => {
  type Listener = (list: { getEntries: () => Array<{ name: string }> }) => void;
  let listener: Listener | null = null;
  const disconnect = jest.fn();
  const originalObserver = (global as { PerformanceObserver?: unknown }).PerformanceObserver;

  const emit = (...urls: string[]) =>
    listener?.({ getEntries: () => urls.map((name) => ({ name })) });

  const libraryLoaded = () => {
    // fbevents.js replaced the queueing stub
    (window.fbq as unknown as { callMethod: () => void }).callMethod = jest.fn();
  };

  beforeEach(() => {
    jest.useFakeTimers();
    listener = null;
    disconnect.mockClear();
    (global as { PerformanceObserver?: unknown }).PerformanceObserver = class {
      constructor(callback: Listener) {
        listener = callback;
      }
      observe() {}
      disconnect() {
        disconnect();
      }
    };
    process.env.NEXT_PUBLIC_META_PIXEL_ID = PIXEL_ID;
    __resetPixelStateForTests();
    delete window.fbq;
    delete window._fbq;
    document.head.innerHTML = '<script></script>';
    window.history.pushState({}, '', '/onboarding');
  });

  afterEach(() => {
    jest.useRealTimers();
    (global as { PerformanceObserver?: unknown }).PerformanceObserver = originalObserver;
  });

  it('resolves "sent" once a request for every event has finished', async () => {
    loadMetaPixel();
    libraryLoaded();
    const settled = jest.fn();
    const watching = watchPixelEvents(['CompleteRegistration', 'StartTrial']).then(settled);

    emit('https://www.facebook.com/tr/?id=1&ev=CompleteRegistration&dl=x');
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();

    emit('https://www.facebook.com/tr/?id=1&ev=StartTrial&dl=x');
    await watching;

    expect(settled).toHaveBeenCalledWith('sent');
    expect(disconnect).toHaveBeenCalled();
  });

  it('ignores requests that are not the awaited events', async () => {
    loadMetaPixel();
    libraryLoaded();
    const settled = jest.fn();
    watchPixelEvents(['CompleteRegistration']).then(settled);

    emit(
      'https://www.facebook.com/tr/?id=1&ev=PageView',
      'https://www.vetify.pro/api/onboarding',
      'https://evil.example/tr/?ev=CompleteRegistration'
    );
    await Promise.resolve();

    expect(settled).not.toHaveBeenCalled();
  });

  it('counts a request without an event name in its URL (POST body) as one event', async () => {
    loadMetaPixel();
    libraryLoaded();
    const watching = watchPixelEvents(['CompleteRegistration', 'StartTrial']);

    emit('https://www.facebook.com/tr/', 'https://www.facebook.com/tr/');

    await expect(watching).resolves.toBe('sent');
  });

  it('gives up with "timeout" so a blocked request never traps the user', async () => {
    loadMetaPixel();
    libraryLoaded();
    const watching = watchPixelEvents(['CompleteRegistration', 'StartTrial'], 1500);

    emit('https://www.facebook.com/tr/?id=1&ev=CompleteRegistration');
    jest.advanceTimersByTime(1500);

    await expect(watching).resolves.toBe('timeout');
    expect(disconnect).toHaveBeenCalled();
  });

  it('does not wait at all when the pixel library is not running', async () => {
    // Never loaded
    await expect(watchPixelEvents(['StartTrial'])).resolves.toBe('not-loaded');

    // Stub in place but fbevents.js blocked or not loaded yet: nothing can be sent
    loadMetaPixel();
    await expect(watchPixelEvents(['StartTrial'])).resolves.toBe('not-loaded');
  });

  it('does not wait for an fbq this app did not load', async () => {
    window.fbq = Object.assign(jest.fn(), { callMethod: jest.fn() }) as unknown as typeof window.fbq;

    await expect(watchPixelEvents(['StartTrial'])).resolves.toBe('not-loaded');
  });
});
