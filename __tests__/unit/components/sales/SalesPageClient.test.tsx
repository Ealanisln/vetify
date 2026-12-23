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
      if (url.includes('type=customers') && url.includes('q=ana')) {
        return jsonResponse([
          { id: 'c-1', name: 'Ana López', phone: '5512345678', email: 'ana@test.com', pets: [{ id: 'p-1', name: 'Firulais', species: 'dog', breed: 'Mestizo' }] },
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
  await addProduct();
}

async function addProduct() {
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

// Refs #309: search results were clickable divs (no role, not focusable) and
// the cart controls had no accessible name.
describe('SalesPageClient: accessible search results and cart (#309)', () => {
  beforeEach(() => {
    openDrawers = [drawerOpenedToday];
    drawerRequestFails = false;
    salePosts = [];
    installFetch();
  });

  it('offers each product result as a button that adds it to the cart', async () => {
    await renderPos();
    const search = screen.getByRole('textbox', { name: 'Buscar productos o servicios' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'con' } });

    const result = await screen.findByRole('button', { name: /Consulta general/ });
    expect(result).toHaveAttribute('type', 'button');
    // A native button is in the tab order and fires click on Enter and Space
    expect(result.tabIndex).toBe(0);
    fireEvent.click(result);

    expect(await screen.findByTestId('cart-item')).toHaveTextContent('Consulta general');
  });

  it('offers each customer result as a button that selects the customer', async () => {
    await renderPos();
    const search = screen.getByRole('textbox', { name: 'Buscar cliente' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'ana' } });

    fireEvent.click(await screen.findByRole('button', { name: /Ana López/ }));

    expect(search).toHaveValue('Ana López');
    expect(screen.queryByRole('button', { name: /Ana López/ })).not.toBeInTheDocument();
    // The pet selector that appears is tied to its visible label
    expect(screen.getByLabelText('Mascota (opcional)').tagName).toBe('SELECT');
  });

  it('names the remove button and the quantity field after the item', async () => {
    await renderPos();
    await fillCart();

    expect(screen.getByRole('spinbutton', { name: 'Cantidad de Consulta general' })).toHaveValue(1);
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Consulta general del carrito' }));

    expect(screen.queryByTestId('cart-item')).not.toBeInTheDocument();
  });

  it('exposes the general sale toggle state', async () => {
    await renderPos();
    const toggle = screen.getByRole('button', { name: /Venta General/ });

    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });
});

// Browser pass of 22/Dec/2026: with a product in the cart the button stayed
// disabled and nothing on screen said a customer was still missing.
describe('SalesPageClient: why the sale cannot be processed yet', () => {
  beforeEach(() => {
    openDrawers = [drawerOpenedToday];
    drawerRequestFails = false;
    salePosts = [];
    installFetch();
  });

  it('says a customer or "Venta General" is missing, tied to the button', async () => {
    await renderPos();
    await addProduct();

    const button = screen.getByTestId('process-sale-button');
    expect(button).toBeDisabled();

    const hint = screen.getByTestId('process-sale-hint');
    expect(hint).toHaveTextContent('Elige un cliente o pulsa "Venta General" para procesar la venta.');
    expect(button).toHaveAccessibleDescription(hint.textContent as string);
  });

  it('removes the hint once "Venta General" is chosen', async () => {
    await renderPos();
    await addProduct();

    fireEvent.click(screen.getByRole('button', { name: /Venta General/ }));

    const button = screen.getByTestId('process-sale-button');
    expect(button).toBeEnabled();
    expect(screen.queryByTestId('process-sale-hint')).not.toBeInTheDocument();
    expect(button).not.toHaveAttribute('aria-describedby');
  });

  it('removes the hint once a customer is chosen', async () => {
    await renderPos();
    await addProduct();

    const search = screen.getByRole('textbox', { name: 'Buscar cliente' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'ana' } });
    fireEvent.click(await screen.findByRole('button', { name: /Ana López/ }));

    expect(screen.getByTestId('process-sale-button')).toBeEnabled();
    expect(screen.queryByTestId('process-sale-hint')).not.toBeInTheDocument();
  });

  it('shows no hint while the cart is empty', async () => {
    await renderPos();

    expect(screen.queryByTestId('process-sale-hint')).not.toBeInTheDocument();
  });

  it('ties the closed drawer notice to the button too', async () => {
    openDrawers = [];
    await renderPos();
    await screen.findByTestId('drawer-closed-alert');
    await fillCart();

    const hint = screen.getByTestId('cash-needs-drawer-hint');
    expect(hint.id).not.toBe('');
    expect(screen.getByTestId('process-sale-button')).toHaveAttribute('aria-describedby', hint.id);
  });
});
