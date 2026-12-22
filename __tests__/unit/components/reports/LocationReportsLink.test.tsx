/**
 * Issue #321: the location report could only be reached by typing its address.
 */
import { render, screen } from '@testing-library/react';
import LocationReportsLink from '@/components/reports/LocationReportsLink';
import { useLocation } from '@/components/providers/LocationProvider';

jest.mock('@/components/providers/LocationProvider', () => ({
  useLocation: jest.fn(),
}));

const mockUseLocation = useLocation as jest.Mock;
const location = (id: string) => ({ id, name: `Sucursal ${id}` });

describe('LocationReportsLink (#321)', () => {
  it('links to the location report when the clinic has several locations', () => {
    mockUseLocation.mockReturnValue({ availableLocations: [location('a'), location('b')] });

    render(<LocationReportsLink />);

    expect(screen.getByRole('link', { name: /reportes por ubicación/i })).toHaveAttribute(
      'href',
      '/dashboard/reports/locations'
    );
  });

  it('shows nothing for a clinic with a single location', () => {
    mockUseLocation.mockReturnValue({ availableLocations: [location('a')] });

    const { container } = render(<LocationReportsLink />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing while the locations are unknown', () => {
    mockUseLocation.mockReturnValue({ availableLocations: undefined });

    const { container } = render(<LocationReportsLink />);

    expect(container).toBeEmptyDOMElement();
  });
});
