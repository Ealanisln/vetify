/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import SalesPageClient from '@/app/dashboard/sales/SalesPageClient';

// Refs #303: the point of sale must say from the start that the drawer is
// closed, link to Caja and let the cashier choose the payment method.

jest.mock('@/components/providers/LocationProvider', () => ({
  useLocation: () => ({ currentLocation: null, isAllLocations: true }),
}));

jest.mock('@/components/providers/CurrencyProvider', () => ({
  useCurrencyCode: () => 'MXN',
  useFormatMoney: () => (amount: number) => `$${Number(amount).toFixed(2)}`,
}));

jest.mock('@/hooks/useStaffPermissions', () => ({
  useStaffPermissions: () => ({ canAccess: () => true, isLoading: false }),
}));

jest.mock('@/components/sales/SaleDetailModal', () => ({
  SaleDetailModal: () => null,
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const yesterday = () => {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return date.toISOString();
};

const drawerOpenedToday = { id: 'd1', status: 'OPEN', openedAt: new Date().toISOString() };
const drawerOpenedYesterday = { id: 'd0', status: 'OPEN', openedAt: yesterday() };

let openDrawers: unknown[];
let drawerRequestFails: boolean;
let salePosts: Array<Record<string, unknown>>;

function jsonResponse(body: unknown, ok = true) {
  return Promise.resolve({ ok, json: () => Promise.resolve(body) });
}

function installFetch() {
  global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);

    if (url.startsWith('/api/caja')) {
      if (drawerRequestFails) return jsonResponse({ error: 'Error interno del servidor' }, false);
      return jsonResponse({ drawers: openDrawers });
    }

    if (url.startsWith('/api/settings/tax-rate')) return jsonResponse({ taxRate: 0.16 });

    if (url.startsWith('/api/sales/search')) {
      if (url.includes('type=products') && url.includes('q=con')) {
        return jsonResponse([
          { id: 'svc-1', name: 'Consulta general', type: 'service', price: 500, category: 'CONSULTATION' },
        ]);
      }
      return jsonResponse([]);
    }

    if (url === '/api/sales' && init?.method === 'POST') {
      salePosts.push(JSON.parse(String(init.body)));
      return jsonResponse({ id: 'sale-1', saleNumber: 'V-0001' });
    }

    return jsonResponse({}, false);
  }) as unknown as typeof fetch;
}

async function renderPos() {
  render(<SalesPageClient tenantId="tenant-1" userId="user-1" />);
  // Wait for the drawer status request to settle
  await waitFor(() =>
    expect((global.fetch as jest.Mock).mock.calls.some(([url]) => String(url).startsWith('/api/caja'))).toBe(true)
  );
}

async function fillCart() {
  fireEvent.click(screen.getByRole('button', { name: /Venta General/ }));
  const search = screen.getByTestId('sale-product-search');
  fireEvent.focus(search);
  fireEvent.change(search, { target: { value: 'con' } });
  fireEvent.click(await screen.findByText('Consulta general'));
  await screen.findByTestId('cart-item');
}

describe('SalesPageClient: drawer status (#303)', () => {
  beforeEach(() => {
    openDrawers = [];
    drawerRequestFails = false;
    salePosts = [];
    installFetch();
  });

  it('warns from the start that the drawer is closed, with a link to Caja', async () => {
    await renderPos();

    const alert = await screen.findByTestId('drawer-closed-alert');
    expect(alert).toHaveTextContent('La caja está cerrada');
    expect(within(alert).getByRole('link', { name: /Abrir caja/ })).toHaveAttribute('href', '/dashboard/caja');
  });

  it('asks only for the open drawers', async () => {
    await renderPos();

    const cajaCall = (global.fetch as jest.Mock).mock.calls.find(([url]) => String(url).startsWith('/api/caja'));
    expect(String(cajaCall[0])).toContain('status=OPEN');
  });

  it('shows no warning when a drawer was opened today', async () => {
    openDrawers = [drawerOpenedToday];
    await renderPos();
    await fillCart();

    expect(screen.queryByTestId('drawer-closed-alert')).not.toBeInTheDocument();
    expect(screen.queryByTestId('drawer-stale-alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('process-sale-button')).toBeEnabled();
  });

  it('warns, without blocking, when the only open drawer is from a previous day', async () => {
    openDrawers = [drawerOpenedYesterday];
    await renderPos();
    await fillCart();

    const alert = await screen.findByTestId('drawer-stale-alert');
    expect(alert).toHaveTextContent('día anterior');
    expect(within(alert).getByRole('link', { name: /Ir a Caja/ })).toHaveAttribute('href', '/dashboard/caja');
    expect(screen.getByTestId('process-sale-button')).toBeEnabled();
  });

  it('does not warn or block when the drawer status could not be read', async () => {
    drawerRequestFails = true;
    await renderPos();
    await fillCart();

    expect(screen.queryByTestId('drawer-closed-alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('process-sale-button')).toBeEnabled();
  });

  it('does not let a cash sale be processed while the drawer is closed', async () => {
    await renderPos();
    await screen.findByTestId('drawer-closed-alert');
    await fillCart();

    const button = screen.getByTestId('process-sale-button');
    expect(button).toBeDisabled();
    expect(screen.getByTestId('cash-needs-drawer-hint')).toHaveTextContent('Abre la caja');

    fireEvent.click(button);
    expect(salePosts).toHaveLength(0);
  });
});

describe('SalesPageClient: payment method (#303)', () => {
  beforeEach(() => {
    openDrawers = [drawerOpenedToday];
    drawerRequestFails = false;
    salePosts = [];
    installFetch();
  });

  it('shows the payment method, cash by default', async () => {
    await renderPos();

    const select = screen.getByLabelText('Forma de pago');
    expect(select).toHaveValue('CASH');
    expect(within(select).getByRole('option', { name: 'Efectivo' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'Tarjeta de crédito' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'Tarjeta de débito' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'Transferencia' })).toBeInTheDocument();
  });

  it('sends the chosen payment method with the sale', async () => {
    await renderPos();
    await fillCart();

    fireEvent.change(screen.getByLabelText('Forma de pago'), { target: { value: 'DEBIT_CARD' } });
    fireEvent.click(screen.getByTestId('process-sale-button'));

    await waitFor(() => expect(salePosts).toHaveLength(1));
    expect(salePosts[0]).toMatchObject({ paymentMethod: 'DEBIT_CARD', amountPaid: 500 });
  });

  it('still sends cash when nothing is changed', async () => {
    await renderPos();
    await fillCart();

    fireEvent.click(screen.getByTestId('process-sale-button'));

    await waitFor(() => expect(salePosts).toHaveLength(1));
    expect(salePosts[0]).toMatchObject({ paymentMethod: 'CASH' });
  });

  it('lets a card sale through while the drawer is closed', async () => {
    openDrawers = [];
    await renderPos();
    await screen.findByTestId('drawer-closed-alert');
    await fillCart();

    fireEvent.change(screen.getByLabelText('Forma de pago'), { target: { value: 'CREDIT_CARD' } });

    const button = screen.getByTestId('process-sale-button');
    expect(button).toBeEnabled();
    expect(screen.queryByTestId('cash-needs-drawer-hint')).not.toBeInTheDocument();

    fireEvent.click(button);
    await waitFor(() => expect(salePosts).toHaveLength(1));
    expect(salePosts[0]).toMatchObject({ paymentMethod: 'CREDIT_CARD' });
  });
});
