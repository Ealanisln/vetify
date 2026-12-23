/**
 * @jest-environment jsdom
 *
 * Browser pass of 22/Dec/2026: the count of a shift's sales plus its cash
 * ins and outs was headed "Txns", an English abbreviation, in four tables.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ShiftHistoryTable } from '@/components/caja/shifts/ShiftHistoryTable';
import { DrawerComparison } from '@/components/caja/reports/DrawerComparison';
import { CashierPerformance } from '@/components/caja/reports/CashierPerformance';
import { CajaReportsMain } from '@/components/caja/reports/CajaReportsMain';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const shift = {
  id: 'shift-1',
  status: 'ENDED' as const,
  startedAt: '2026-12-22T15:00:00.000Z',
  endedAt: '2026-12-22T23:00:00.000Z',
  startingBalance: 500,
  endingBalance: 900,
  expectedBalance: 900,
  difference: 0,
  cashier: { id: 'staff-1', name: 'Ana López' },
  drawer: { id: 'drawer-1', locationId: null },
  handedOffTo: null,
  _count: { transactions: 7 },
  transactionCount: 7,
};

const drawer = {
  drawerId: 'drawer-1',
  locationId: null,
  income: 400,
  expenses: 0,
  net: 400,
  transactionCount: 7,
  shiftCount: 1,
  totalDifference: 0,
};

const cashier = {
  cashierId: 'staff-1',
  cashierName: 'Ana López',
  shiftCount: 1,
  totalHours: 8,
  transactionCount: 7,
  totalDifference: 0,
  accuracy: 100,
};

function expectMovementsColumn() {
  expect(screen.getByRole('columnheader', { name: 'Movimientos' })).toBeInTheDocument();
  expect(screen.queryByText('Txns')).not.toBeInTheDocument();
}

describe('"Movimientos" column in Caja', () => {
  it('heads the shift history', () => {
    render(<ShiftHistoryTable shifts={[shift]} loading={false} onShiftClick={jest.fn()} />);

    expectMovementsColumn();
  });

  it('heads the drawer comparison', () => {
    render(<DrawerComparison data={[drawer]} />);

    expectMovementsColumn();
  });

  it('heads the cashier performance', () => {
    render(<CashierPerformance data={[cashier]} />);

    expectMovementsColumn();
  });

  it('heads the shifts of the period in the reports', async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            period: { start: '2026-12-22', end: '2026-12-22' },
            summary: { totalIncome: 400, totalExpenses: 0, netTotal: 400, transactionCount: 7, avgTransactionValue: 57 },
            byTransactionType: {},
            discrepancies: { totalDifference: 0, shiftsWithDifference: 0, worstDiscrepancy: 0 },
            byDrawer: [drawer],
            byCashier: [cashier],
            shifts: [shift],
          }),
      })
    ) as unknown as typeof fetch;

    render(<CajaReportsMain tenantId="tenant-1" />);
    fireEvent.click(await screen.findByRole('button', { name: /Turnos/ }));

    expect(await screen.findByText('Turnos del Período')).toBeInTheDocument();
    expectMovementsColumn();
  });
});
