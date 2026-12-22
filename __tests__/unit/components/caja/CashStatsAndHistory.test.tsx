import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CashStats } from '@/components/caja/CashStats';
import { TransactionHistory } from '@/components/caja/TransactionHistory';

// Refs #317 (cards refresh right away, one money format) and #314 (cash in and
// cash out in the recent transactions).

jest.mock('@/components/sales/SaleDetailModal', () => ({
  SaleDetailModal: () => null,
}));

function installFetch(body: unknown) {
  global.fetch = jest.fn(() =>
    Promise.resolve({ ok: true, json: () => Promise.resolve(body) })
  ) as unknown as typeof fetch;
}

const stats = {
  totalIncome: 1190,
  totalExpenses: 200,
  netTotal: 990,
  transactionCount: 4,
  currentBalance: 1990,
  isDrawerOpen: true,
};

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('CashStats (#317)', () => {
  it('fetches again as soon as the refresh key changes', async () => {
    installFetch(stats);
    const { rerender } = render(<CashStats tenantId="tenant-1" refreshKey={0} />);
    await screen.findByText('Cajón abierto');
    expect(global.fetch).toHaveBeenCalledTimes(1);

    installFetch({ ...stats, currentBalance: 0, isDrawerOpen: false });
    rerender(<CashStats tenantId="tenant-1" refreshKey={1} />);

    expect(await screen.findByText('Cajón cerrado')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('formats amounts like the rest of the app', async () => {
    installFetch(stats);
    render(<CashStats tenantId="tenant-1" />);

    expect(await screen.findByText('$1,190.00')).toBeInTheDocument();
    expect(screen.getByText('$200.00')).toBeInTheDocument();
    expect(screen.getByText('$1,990.00')).toBeInTheDocument();
  });

  it('does not log the stats to the console', async () => {
    installFetch(stats);
    render(<CashStats tenantId="tenant-1" />);
    await screen.findByText('Cajón abierto');

    expect(console.log).not.toHaveBeenCalled();
  });
});

const movement = (overrides: Record<string, unknown>) => ({
  id: 'movement-1',
  type: 'SALE_CASH',
  amount: 1190,
  paymentMethod: 'CASH',
  description: 'Venta V-001',
  customerName: 'Carla',
  createdAt: '2026-12-22T18:00:00.000Z',
  status: 'COMPLETED',
  saleId: 'sale-1',
  ...overrides,
});

describe('TransactionHistory (#314, #317)', () => {
  it('shows a withdrawal as cash out with its reason', async () => {
    installFetch([
      movement({
        id: 'm-2',
        type: 'WITHDRAWAL',
        amount: 200,
        description: 'Pago a proveedor',
        customerName: '',
        saleId: null,
      }),
    ]);
    render(<TransactionHistory tenantId="tenant-1" />);

    expect(await screen.findByText('Pago a proveedor')).toBeInTheDocument();
    expect(screen.getByText('-$200.00')).toBeInTheDocument();
    expect(screen.getByText('Salida')).toBeInTheDocument();
  });

  it('shows a deposit as cash in', async () => {
    installFetch([
      movement({ id: 'm-3', type: 'DEPOSIT', amount: 150.5, description: 'Cambio de fondo', customerName: '', saleId: null }),
    ]);
    render(<TransactionHistory tenantId="tenant-1" />);

    expect(await screen.findByText('+$150.50')).toBeInTheDocument();
    expect(screen.getByText('Entrada')).toBeInTheDocument();
  });

  it('keeps sales as income, with two decimals', async () => {
    installFetch([movement({})]);
    render(<TransactionHistory tenantId="tenant-1" />);

    expect(await screen.findByText('+$1,190.00')).toBeInTheDocument();
    expect(screen.getByText('Carla')).toBeInTheDocument();
  });

  it('shows refunds and outgoing adjustments as cash out', async () => {
    installFetch([
      movement({ id: 'm-4', type: 'REFUND_CASH', amount: 40, description: 'Devolución', saleId: null }),
      movement({ id: 'm-5', type: 'ADJUSTMENT_OUT', amount: 5, description: 'Ajuste', saleId: null }),
    ]);
    render(<TransactionHistory tenantId="tenant-1" />);

    expect(await screen.findByText('-$40.00')).toBeInTheDocument();
    expect(screen.getByText('-$5.00')).toBeInTheDocument();
  });

  it('fetches again as soon as the refresh key changes', async () => {
    installFetch([]);
    const { rerender } = render(<TransactionHistory tenantId="tenant-1" refreshKey={0} />);
    await screen.findByText('No hay transacciones recientes');

    installFetch([movement({})]);
    rerender(<TransactionHistory tenantId="tenant-1" refreshKey={1} />);

    await waitFor(() => expect(screen.getByText('Venta V-001')).toBeInTheDocument());
  });
});
