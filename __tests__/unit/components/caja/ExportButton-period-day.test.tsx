/**
 * @jest-environment ./__tests__/utils/jsdom-timezone-environment.cjs
 * @timezone America/Tijuana
 *
 * The CSV names the period of the report. The period is a pair of clinic
 * calendar days: reading its instants on the browser clock moves the dates
 * when the browser is not in the clinic's timezone (here two hours behind
 * Mexico City), and the file was dated with the UTC day.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { render, screen, fireEvent } from '@testing-library/react';
import { ExportButton } from '@/components/caja/reports/ExportButton';

const report = {
  // Dec 20 to Dec 22 in a Mexico City clinic.
  period: {
    start: '2026-12-20T06:00:00.000Z',
    end: '2026-12-23T05:59:59.999Z',
    startDate: '2026-12-20',
    endDate: '2026-12-22',
  },
  summary: { totalIncome: 0, totalExpenses: 0, netTotal: 0, transactionCount: 0, avgTransactionValue: 0 },
  byTransactionType: {},
  discrepancies: { totalDifference: 0, shiftsWithDifference: 0 },
  shifts: [],
};

let csvParts: string[] = [];
let downloadName = '';

beforeEach(() => {
  csvParts = [];
  downloadName = '';
  jest.useFakeTimers();
  // Dec 22, 17:00 in Tijuana: already Dec 23 in UTC.
  jest.setSystemTime(new Date('2026-12-23T01:00:00.000Z'));
  jest.spyOn(global, 'Blob').mockImplementation(((parts: string[]) => {
    csvParts = parts;
    return {};
  }) as any);
  (URL as any).createObjectURL = jest.fn(() => 'blob:report');
  (URL as any).revokeObjectURL = jest.fn();
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloadName = this.download;
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const exportCsv = () => {
  render(<ExportButton data={report} />);
  fireEvent.click(screen.getByRole('button', { name: 'Exportar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
  return csvParts.join('').split('\n');
};

describe('ExportButton CSV', () => {
  it('runs in a browser that is not in the clinic timezone', () => {
    expect(new Date('2026-12-22T12:00:00.000Z').getTimezoneOffset()).toBe(480);
  });

  it('writes the clinic days of the period', () => {
    const lines = exportCsv();

    expect(lines[1]).toBe('Período: 20 dic 2026 - 22 dic 2026');
  });

  it('dates the file with the local day, not the UTC day', () => {
    exportCsv();

    expect(downloadName).toBe('reporte-caja-2026-12-22.csv');
  });
});
