/**
 * Meta Pixel loader (#300): the pixel ID is initialised exactly once, however
 * many times the loader runs.
 */
import { loadMetaPixel, initMetaPixel, trackEvent } from '@/lib/analytics/meta-pixel';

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
