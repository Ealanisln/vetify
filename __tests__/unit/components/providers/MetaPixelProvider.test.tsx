/**
 * MetaPixelProvider (#300): loads the pixel on marketing pages only and gets
 * rid of it when the visitor moves into the app.
 */
import { render } from '@testing-library/react';

let mockPathname = '/';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

const mockLoadMetaPixel = jest.fn(() => true);
const mockTrackPageView = jest.fn();
const mockIsPixelLoaded = jest.fn(() => false);
jest.mock('@/lib/analytics/meta-pixel', () => ({
  loadMetaPixel: () => mockLoadMetaPixel(),
  trackPageView: () => mockTrackPageView(),
  isPixelLoaded: () => mockIsPixelLoaded(),
}));

let mockTrackingEnabled = true;
jest.mock('@/lib/analytics/privacy', () => ({
  isTrackingEnabled: () => mockTrackingEnabled,
}));

import { MetaPixelProvider } from '@/components/providers/MetaPixelProvider';

describe('MetaPixelProvider', () => {
  const reload = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockTrackingEnabled = true;
    mockIsPixelLoaded.mockReturnValue(false);
  });

  const renderAt = (pathname: string) => {
    mockPathname = pathname;
    return render(
      <MetaPixelProvider reloadPage={reload}>
        <p>contenido</p>
      </MetaPixelProvider>
    );
  };

  it('loads the pixel and tracks one page view on a marketing page', () => {
    renderAt('/precios');

    expect(mockLoadMetaPixel).toHaveBeenCalledTimes(1);
    expect(mockTrackPageView).toHaveBeenCalledTimes(1);
  });

  it('does not load the pixel inside the dashboard', () => {
    renderAt('/dashboard/customers/new');

    expect(mockLoadMetaPixel).not.toHaveBeenCalled();
    expect(mockTrackPageView).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads the page when the pixel is still in memory on arriving at the dashboard', () => {
    mockIsPixelLoaded.mockReturnValue(true);

    renderAt('/dashboard');

    expect(reload).toHaveBeenCalledTimes(1);
    expect(mockTrackPageView).not.toHaveBeenCalled();
  });

  it('tracks a page view on each marketing navigation and never re-initialises', () => {
    const view = renderAt('/');
    mockPathname = '/precios';
    view.rerender(
      <MetaPixelProvider reloadPage={reload}>
        <p>contenido</p>
      </MetaPixelProvider>
    );

    expect(mockTrackPageView).toHaveBeenCalledTimes(2);
  });

  it('does nothing when tracking is disabled', () => {
    mockTrackingEnabled = false;
    mockIsPixelLoaded.mockReturnValue(true);

    renderAt('/dashboard');
    renderAt('/precios');

    expect(mockLoadMetaPixel).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
