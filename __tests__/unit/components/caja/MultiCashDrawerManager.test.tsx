import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { toast } from 'sonner';
import { MultiCashDrawerManager } from '@/components/caja/MultiCashDrawerManager';

// Refs #315: the Gestión tab showed a shortage as "$-28" and a matching
// count as "+$0 (sobrante)".

let mockCurrentLocation: { id: string; name: string } | null = null;

jest.mock('@/components/providers/LocationProvider', () => ({
  useLocation: () => ({ currentLocation: mockCurrentLocation, isAllLocations: !mockCurrentLocation }),
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn() },
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

beforeEach(() => {
  mockCurrentLocation = null;
  jest.clearAllMocks();
});

const closedDrawer = (overrides: Record<string, unknown> = {}) => ({
  id: 'drawer-1',
  status: 'CLOSED',
  openedAt: '2026-12-21T15:00:00.000Z',
  closedAt: '2026-12-22T01:00:00.000Z',
  initialAmount: 1000,
  expectedAmount: 1928,
  finalAmount: 1900,
  difference: -28,
  openedBy: { id: 'u1', name: 'Ana' },
  closedBy: { id: 'u1', name: 'Ana' },
  location: null,
  ...overrides,
});

function installFetch(drawers: unknown[]) {
  global.fetch = jest.fn(() =>
    Promise.resolve({
      ok: true,
      json: () =>
        Promise.resolve({
          drawers,
          planLimits: { limit: 1, current: 0, remaining: 1, canAdd: true },
        }),
    })
  ) as unknown as typeof fetch;
}

async function renderWith(drawers: unknown[]) {
  installFetch(drawers);
  const view = render(<MultiCashDrawerManager tenantId="tenant-1" />);
  await screen.findByText('Ana');
  return view;
}

describe('MultiCashDrawerManager: closing difference (#315)', () => {
  it('names a shortage instead of showing a negative amount', async () => {
    const { container } = await renderWith([closedDrawer()]);

    expect(screen.getByTestId('drawer-difference')).toHaveTextContent('Faltante de $28');
    expect(container.textContent).not.toContain('$-28');
  });

  it('names a surplus', async () => {
    await renderWith([closedDrawer({ finalAmount: 1950, difference: 22 })]);

    expect(screen.getByTestId('drawer-difference')).toHaveTextContent('Sobrante de $22');
  });

  it('says there is no difference when the count matched', async () => {
    await renderWith([closedDrawer({ finalAmount: 1928, difference: 0 })]);

    expect(screen.getByTestId('drawer-difference')).toHaveTextContent('Sin diferencia');
  });

  it('renders a closed drawer that has no stored difference', async () => {
    await renderWith([closedDrawer({ difference: null, expectedAmount: null, finalAmount: null })]);

    expect(screen.queryByTestId('drawer-difference')).not.toBeInTheDocument();
  });

  it('uses the same wording in the detail', async () => {
    await renderWith([closedDrawer()]);

    fireEvent.click(screen.getByRole('button', { name: 'Ver detalles de la caja' }));

    const detail = screen.getByTestId('drawer-detail-difference');
    expect(detail).toHaveTextContent('Faltante de $28');
    expect(detail).not.toHaveTextContent('+');
  });

  it('does not call a matching count a surplus in the detail', async () => {
    await renderWith([closedDrawer({ finalAmount: 1928, difference: 0 })]);

    fireEvent.click(screen.getByRole('button', { name: 'Ver detalles de la caja' }));

    const detail = screen.getByTestId('drawer-detail-difference');
    expect(detail).toHaveTextContent('Sin diferencia');
    expect(detail).not.toHaveTextContent('sobrante');
  });
});

const openDrawerRow = (overrides: Record<string, unknown> = {}) =>
  closedDrawer({
    id: 'drawer-open',
    status: 'OPEN',
    closedAt: undefined,
    expectedAmount: null,
    finalAmount: null,
    difference: null,
    closedBy: undefined,
    ...overrides,
  });

const ALREADY_OPEN = 'Ya hay una caja abierta en esta ubicación. Ciérrala antes de abrir otra.';

describe('MultiCashDrawerManager: Nueva Caja (#330 follow-up)', () => {
  it('disables Nueva Caja and says why when a drawer is already open', async () => {
    await renderWith([openDrawerRow()]);

    const button = screen.getByRole('button', { name: /Nueva Caja/ });
    expect(button).toBeDisabled();
    expect(screen.getByText(ALREADY_OPEN)).toBeInTheDocument();
  });

  it('keeps Nueva Caja enabled when every drawer is closed', async () => {
    await renderWith([closedDrawer()]);

    expect(screen.getByRole('button', { name: /Nueva Caja/ })).toBeEnabled();
    expect(screen.queryByText(ALREADY_OPEN)).not.toBeInTheDocument();
  });

  it('looks at the open drawer of the current location only', async () => {
    mockCurrentLocation = { id: 'location-1', name: 'Centro' };
    await renderWith([openDrawerRow({ location: { id: 'location-2', name: 'Norte' } })]);

    expect(screen.getByRole('button', { name: /Nueva Caja/ })).toBeEnabled();
  });

  it('disables Nueva Caja when the current location has its drawer open', async () => {
    mockCurrentLocation = { id: 'location-1', name: 'Centro' };
    await renderWith([openDrawerRow({ location: { id: 'location-1', name: 'Centro' } })]);

    expect(screen.getByRole('button', { name: /Nueva Caja/ })).toBeDisabled();
  });

  it('does not count a drawer with location when working without location', async () => {
    await renderWith([openDrawerRow({ location: { id: 'location-1', name: 'Centro' } })]);

    expect(screen.getByRole('button', { name: /Nueva Caja/ })).toBeEnabled();
  });
});

describe('MultiCashDrawerManager: list and notices (#317)', () => {
  it('asks only for the drawers of the day', async () => {
    await renderWith([closedDrawer()]);

    const url = String((global.fetch as jest.Mock).mock.calls[0][0]);
    expect(url).toContain('status=ALL');
    expect(url).toContain('scope=today');
  });

  it('shows amounts with two decimals', async () => {
    await renderWith([closedDrawer()]);

    expect(screen.getByText('$1,000.00')).toBeInTheDocument();
    expect(screen.getByTestId('drawer-difference')).toHaveTextContent('Faltante de $28.00');

    fireEvent.click(screen.getByRole('button', { name: 'Ver detalles de la caja' }));
    expect(screen.getByText('$1,928.00')).toBeInTheDocument();
    expect(screen.getByText('$1,900.00')).toBeInTheDocument();
  });

  it('shows the message of the server with the app notice when opening fails', async () => {
    window.alert = jest.fn();
    global.fetch = jest.fn((input: RequestInfo | URL) => {
      if (String(input).startsWith('/api/caja/open')) {
        return Promise.resolve({
          ok: false,
          status: 409,
          json: () => Promise.resolve({ error: ALREADY_OPEN, code: 'DRAWER_ALREADY_OPEN' }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            drawers: [closedDrawer()],
            planLimits: { limit: 1, current: 0, remaining: 1, canAdd: true },
          }),
      });
    }) as unknown as typeof fetch;

    render(<MultiCashDrawerManager tenantId="tenant-1" />);
    await screen.findByText('Ana');
    fireEvent.click(screen.getByRole('button', { name: /Nueva Caja/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Apertura' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(ALREADY_OPEN));
    expect(window.alert).not.toHaveBeenCalled();
  });

  it('warns about an invalid opening amount with the app notice', async () => {
    window.alert = jest.fn();
    await renderWith([closedDrawer()]);

    fireEvent.click(screen.getByRole('button', { name: /Nueva Caja/ }));
    fireEvent.change(screen.getByLabelText('Monto inicial en efectivo'), { target: { value: '-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Apertura' }));

    expect(toast.error).toHaveBeenCalledWith('Ingresa un monto inicial válido');
    expect(window.alert).not.toHaveBeenCalled();
  });
});
