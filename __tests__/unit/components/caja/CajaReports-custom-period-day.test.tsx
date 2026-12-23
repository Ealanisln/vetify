/**
 * @jest-environment ./__tests__/utils/jsdom-timezone-environment.cjs
 * @timezone America/Mexico_City
 *
 * The custom period is picked as two calendar days (yyyy-MM-dd). Reading
 * those strings with `new Date()` gives UTC midnight, which west of Greenwich
 * is still the day before: the label said "19 dic - 21 dic" for the 20th to
 * the 22nd, and the report was asked for those earlier days too.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CajaReportsMain } from '@/components/caja/reports/CajaReportsMain';
import { getPeriodDates } from '@/components/caja/reports/PeriodSelector';

jest.mock('@/components/caja/reports/ShiftDetailModal', () => ({ ShiftDetailModal: () => null }));

const emptyReport = {
  period: {
    start: '2026-12-22T06:00:00.000Z',
    end: '2026-12-23T05:59:59.999Z',
    startDate: '2026-12-22',
    endDate: '2026-12-22',
  },
  summary: { totalIncome: 0, totalExpenses: 0, netTotal: 0, transactionCount: 0, avgTransactionValue: 0 },
  byTransactionType: {},
  discrepancies: { totalDifference: 0, shiftsWithDifference: 0, worstDiscrepancy: 0 },
  byDrawer: [],
  byCashier: [],
  shifts: [],
};

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => emptyReport });
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

describe('getPeriodDates', () => {
  it('runs in a browser behind UTC', () => {
    expect(new Date('2026-12-22T12:00:00.000Z').getTimezoneOffset()).toBe(360);
  });

  it('keeps the custom days that were picked and names them in the label', () => {
    expect(getPeriodDates('custom', '2026-12-20', '2026-12-22')).toEqual({
      type: 'custom',
      startDate: '2026-12-20',
      endDate: '2026-12-22',
      label: '20 dic - 22 dic',
    });
  });

  it('does not break when a custom date was left empty', () => {
    expect(getPeriodDates('custom', '', '2026-12-22').label).toBe('Personalizado');
  });

  it('"Hoy" is the browser\'s day at 19:00, not the UTC day', () => {
    jest.useFakeTimers();
    // Dec 22, 19:00 in Mexico City: already Dec 23 in UTC.
    jest.setSystemTime(new Date('2026-12-23T01:00:00.000Z'));

    const today = getPeriodDates('day');

    expect(today.startDate).toBe('2026-12-22');
    expect(today.endDate).toBe('2026-12-22');
  });
});

describe('CajaReportsMain custom period', () => {
  it('shows the days that were picked and asks the API for those same days', async () => {
    const { container } = render(<CajaReportsMain tenantId="tenant-1" />);

    const trigger = screen.getByRole('button', { name: 'Hoy' });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Personalizado' }));
    // Picking "Personalizado" closes the menu; the date inputs show on reopening it.
    fireEvent.click(trigger);

    const [from, to] = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="date"]')
    );
    fireEvent.change(from, { target: { value: '2026-12-20' } });
    fireEvent.change(to, { target: { value: '2026-12-22' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));

    expect(await screen.findByRole('button', { name: '20 dic - 22 dic' })).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/caja/reports?period=custom&startDate=2026-12-20&endDate=2026-12-22'
      )
    );
  });
});
