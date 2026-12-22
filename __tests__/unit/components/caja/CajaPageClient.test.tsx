import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CajaPageClient } from '@/components/caja/CajaPageClient';

// Refs #317: the summary cards waited up to 30 s after opening or closing the
// drawer, and at 375 px the header overflowed the page.

jest.mock('@/hooks/useStaffPermissions', () => ({
  useStaffPermissions: () => ({ canAccess: () => true, isLoading: false }),
}));

jest.mock('@/components/caja/CashDrawerMain', () => ({
  CashDrawerMain: ({ onDrawerActivity }: { onDrawerActivity?: () => void }) => (
    <button onClick={onDrawerActivity}>simulate drawer activity</button>
  ),
}));

jest.mock('@/components/caja/CashStats', () => ({
  CashStats: ({ refreshKey }: { refreshKey?: number }) => (
    <div data-testid="stats-refresh">{refreshKey}</div>
  ),
}));

jest.mock('@/components/caja/TransactionHistory', () => ({
  TransactionHistory: ({ refreshKey }: { refreshKey?: number }) => (
    <div data-testid="history-refresh">{refreshKey}</div>
  ),
}));

jest.mock('@/components/caja/MultiCashDrawerManager', () => ({
  MultiCashDrawerManager: () => null,
}));
jest.mock('@/components/caja/ShiftManagement', () => ({ ShiftManagement: () => null }));
jest.mock('@/components/caja/reports/CajaReportsMain', () => ({ CajaReportsMain: () => null }));

describe('CajaPageClient (#317)', () => {
  it('refreshes the summary cards and the history right after drawer activity', () => {
    render(<CajaPageClient tenantId="tenant-1" />);
    expect(screen.getByTestId('stats-refresh')).toHaveTextContent('0');

    fireEvent.click(screen.getByRole('button', { name: 'simulate drawer activity' }));

    expect(screen.getByTestId('stats-refresh')).toHaveTextContent('1');
    expect(screen.getByTestId('history-refresh')).toHaveTextContent('1');
  });

  it('stacks the title and the tabs on a narrow screen', () => {
    render(<CajaPageClient tenantId="tenant-1" />);

    const header = screen.getByTestId('caja-header');
    expect(header).toHaveClass('flex-col');
    expect(header).toHaveClass('lg:flex-row');

    // Four tabs do not fit in one row at 375 px: two columns until sm
    const tabs = screen.getByTestId('caja-view-tabs');
    expect(tabs).toHaveClass('grid', 'grid-cols-2', 'sm:flex');
    expect(tabs.querySelectorAll('button')).toHaveLength(4);
  });
});
