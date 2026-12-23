/**
 * @jest-environment ./__tests__/utils/jsdom-timezone-environment.cjs
 * @timezone America/Mexico_City
 *
 * The history is picked by calendar day (yyyy-MM-dd). Reading that string
 * with `new Date()` gives UTC midnight, which west of Greenwich is still the
 * day before: the heading said "21 de diciembre" for the 22nd.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ShiftManagement } from '@/components/caja/ShiftManagement';

jest.mock('@/components/caja/shifts/StartShiftDialog', () => ({ StartShiftDialog: () => null }));
jest.mock('@/components/caja/shifts/EndShiftDialog', () => ({ EndShiftDialog: () => null }));
jest.mock('@/components/caja/shifts/HandoffDialog', () => ({ HandoffDialog: () => null }));

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ shifts: [], count: 0, activeCount: 0 }),
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  jest.clearAllMocks();
});

describe('ShiftManagement history', () => {
  it('runs in a browser behind UTC', () => {
    expect(new Date('2026-12-22T12:00:00.000Z').getTimezoneOffset()).toBe(360);
  });

  it('names the selected day in the heading and asks the API for that same day', async () => {
    const { container } = render(<ShiftManagement tenantId="tenant-1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Historial' }));

    const dayPicker = await waitFor(() => {
      const input = container.querySelector('input[type="date"]');
      expect(input).not.toBeNull();
      return input as HTMLInputElement;
    });
    fireEvent.change(dayPicker, { target: { value: '2026-12-22' } });

    expect(await screen.findByText('Turnos del 22 de diciembre, 2026')).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/caja/shifts?date=2026-12-22')
    );
  });
});
