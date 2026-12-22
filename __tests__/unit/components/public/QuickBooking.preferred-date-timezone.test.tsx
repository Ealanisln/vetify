/**
 * @jest-environment ./__tests__/utils/jsdom-timezone-environment.cjs
 * @timezone America/Mexico_City
 *
 * Issue #320: the day picked in the public booking form was parsed as UTC
 * midnight and printed in local time, so a client west of UTC read the day
 * before in the confirmation. This file runs in Mexico City time whatever the
 * machine's zone is (CI runs in UTC, where the bug cannot show).
 */
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QuickBooking } from '@/components/public/QuickBooking';
import { createMockPublicTenant, createMockPublicService } from '../../../utils/public-test-factories';

// Mock next/link
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({
    children,
    href,
  }: {
    children: React.ReactNode;
    href: string;
  }) => <a href={href}>{children}</a>,
}));

// Mock useThemeAware hook
jest.mock('@/hooks/useThemeAware', () => ({
  useThemeAware: () => ({ isDark: false }),
}));

// Mock theme utilities
jest.mock('@/lib/themes', () => ({
  getTheme: () => ({
    id: 'modern',
    name: 'Modern',
    colors: {
      primary: '#75a99c',
      text: '#1a1a1a',
      textMuted: '#6b7280',
      cardBg: '#ffffff',
      background: '#f9fafb',
      backgroundAlt: '#f3f4f6',
      border: '#e5e7eb',
    },
    typography: {
      fontFamily: 'Inter, sans-serif',
      headingWeight: 700,
    },
    layout: {
      borderRadius: '0.5rem',
    },
  }),
  getThemeClasses: () => ({
    button: 'rounded-lg',
    card: 'border',
    input: 'rounded-lg border',
  }),
}));

// Mock color-utils
jest.mock('@/lib/color-utils', () => ({
  generateDarkColors: () => ({
    text: '#f9fafb',
    textMuted: '#9ca3af',
    cardBg: '#1f2937',
    background: '#111827',
    backgroundAlt: '#1f2937',
    border: '#374151',
  }),
}));

// date-format is deliberately not mocked: the real helper is under test.

const mockFetch = jest.fn();
global.fetch = mockFetch;

describe('QuickBooking confirmation west of UTC (#320)', () => {
  const tenant = createMockPublicTenant({
    slug: 'test-clinic',
    publicServices: [
      createMockPublicService({ title: 'Consulta General', description: 'General consultation', price: '$500' }),
    ],
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('runs in a timezone where the bug shows', () => {
    // UTC midnight of Dec 23 is still Dec 22 in Mexico City.
    expect(new Date('2026-12-23').getDate()).toBe(22);
  });

  it('shows the same day the client picked', async () => {
    const okResponse = (data: unknown) => ({
      ok: true,
      json: () => Promise.resolve({ success: true, data }),
    });
    mockFetch
      .mockResolvedValueOnce(okResponse({ date: '2026-12-23', workingDay: true, availableSlots: [] }))
      .mockResolvedValue(
        okResponse({
          appointmentRequest: { id: 'appt-1', petName: 'Firulais', service: 'Consulta', status: 'PENDING' },
        })
      );

    render(<QuickBooking tenant={tenant} />);

    await act(async () => {
      fireEvent.change(screen.getByLabelText(/nombre completo/i), { target: { value: 'Juan García' } });
      fireEvent.change(screen.getByLabelText(/teléfono/i), { target: { value: '5551234567' } });
      fireEvent.change(screen.getByPlaceholderText(/nombre de tu mascota/i), { target: { value: 'Firulais' } });
      fireEvent.change(screen.getByLabelText(/fecha preferida/i), { target: { value: '2026-12-23' } });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Solicitar Cita' }));
    });

    await waitFor(() => {
      expect(screen.getByText(/detalles de tu solicitud/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/23.*dic.*2026/i)).toBeInTheDocument();
    expect(screen.queryByText(/22.*dic.*2026/i)).not.toBeInTheDocument();
  });
});
