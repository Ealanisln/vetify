import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CashDrawerMain } from '@/components/caja/CashDrawerMain';

// Refs #315: closing the drawer must show the difference before confirming,
// ask for confirmation when it is not zero and leave the summary on screen.

jest.mock('@/components/providers/LocationProvider', () => ({
  useLocation: () => ({ currentLocation: null, isAllLocations: true }),
}));

const openDrawer = {
  id: 'drawer-1',
  status: 'OPEN',
  openedAt: new Date().toISOString(),
  initialAmount: 1000,
  openedBy: { name: 'Ana' },
  location: null,
};

const closedDrawerFromList = {
  id: 'drawer-0',
  status: 'CLOSED',
  openedAt: '2026-12-20T15:00:00.000Z',
  closedAt: '2026-12-21T01:00:00.000Z',
  initialAmount: 500,
  expectedAmount: 750,
  finalAmount: 760,
  difference: 10,
  openedBy: { name: 'Ana' },
  closedBy: { name: 'Luis' },
  location: null,
};

interface Scenario {
  open: unknown[];
  lastClosed: unknown[];
  totalCash: number;
}

let scenario: Scenario;
let closeCalls: Array<Record<string, unknown>>;
let summaryUrls: string[];

function jsonResponse(body: unknown, ok = true) {
  return Promise.resolve({ ok, json: () => Promise.resolve(body) });
}

function installFetch() {
  global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);

    if (url.startsWith('/api/caja/close')) {
      const body = JSON.parse(String(init?.body));
      closeCalls.push(body);
      const expected = 1000 + scenario.totalCash;
      const closed = {
        ...openDrawer,
        status: 'CLOSED',
        closedAt: new Date().toISOString(),
        // Prisma Decimals reach the client as strings
        expectedAmount: String(expected),
        finalAmount: String(body.finalAmount),
        difference: String(body.finalAmount - expected),
        closedBy: { name: 'Ana' },
      };
      scenario = { ...scenario, open: [], lastClosed: [closed] };
      return jsonResponse(closed);
    }

    if (url.startsWith('/api/caja/transactions')) {
      summaryUrls.push(url);
      return jsonResponse({
        totalSales: scenario.totalCash,
        totalCash: scenario.totalCash,
        totalCard: 0,
        transactionCount: 3,
      });
    }

    if (url.startsWith('/api/staff')) {
      return jsonResponse({ staff: [] });
    }

    if (url.startsWith('/api/caja?')) {
      const drawers = url.includes('status=CLOSED') ? scenario.lastClosed : scenario.open;
      return jsonResponse({ drawers });
    }

    return jsonResponse({}, false);
  }) as unknown as typeof fetch;
}

async function openCloseForm(counted: string) {
  render(<CashDrawerMain tenantId="tenant-1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Cerrar Caja/ }));
  await screen.findByText(/Efectivo esperado:/);
  fireEvent.change(screen.getByLabelText('Efectivo contado en caja'), {
    target: { value: counted },
  });
}

describe('CashDrawerMain: closing the drawer (#315)', () => {
  beforeEach(() => {
    scenario = { open: [openDrawer], lastClosed: [], totalCash: 928 };
    closeCalls = [];
    summaryUrls = [];
    installFetch();
  });

  it('shows the shortage while the count is being typed, before confirming', async () => {
    await openCloseForm('1900');

    const difference = await screen.findByTestId('closing-difference');
    expect(difference).toHaveTextContent('Faltante');
    expect(difference).toHaveTextContent('$28');
    expect(closeCalls).toHaveLength(0);
  });

  it('shows a surplus when more cash is counted than expected', async () => {
    await openCloseForm('1950');

    const difference = await screen.findByTestId('closing-difference');
    expect(difference).toHaveTextContent('Sobrante');
    expect(difference).toHaveTextContent('$22');
  });

  it('asks for confirmation instead of closing when there is a difference', async () => {
    await openCloseForm('1900');

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Cierre' }));

    const confirmation = await screen.findByTestId('closing-confirmation');
    expect(confirmation).toHaveTextContent('faltante de $28');
    expect(confirmation).toHaveTextContent('$1,928');
    expect(confirmation).toHaveTextContent('$1,900');
    expect(closeCalls).toHaveLength(0);
  });

  it('lets the cashier go back and fix a mistyped count', async () => {
    await openCloseForm('1900');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Cierre' }));
    await screen.findByTestId('closing-confirmation');

    fireEvent.click(screen.getByRole('button', { name: 'Corregir conteo' }));

    expect(screen.queryByTestId('closing-confirmation')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Efectivo contado en caja')).toHaveValue(1900);
    expect(closeCalls).toHaveLength(0);
  });

  it('closes after the difference is confirmed and leaves the summary on screen', async () => {
    await openCloseForm('1900');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Cierre' }));
    await screen.findByTestId('closing-confirmation');

    fireEvent.click(screen.getByRole('button', { name: /Cerrar con faltante/ }));

    await waitFor(() => expect(closeCalls).toHaveLength(1));
    expect(closeCalls[0]).toMatchObject({ drawerId: 'drawer-1', finalAmount: 1900 });

    const summary = await screen.findByTestId('closure-summary');
    expect(within(summary).getByText('Resumen de Cierre')).toBeInTheDocument();
    expect(summary).toHaveTextContent('$1,928');
    expect(summary).toHaveTextContent('$1,900');
    expect(summary).toHaveTextContent('$28');
    expect(summary).toHaveTextContent('Faltante');
    expect(summary).toHaveTextContent('Ana');
  });

  it('closes in one step when the count matches the expected cash', async () => {
    await openCloseForm('1928');

    expect(await screen.findByTestId('closing-difference')).toHaveTextContent('Sin diferencia');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Cierre' }));

    await waitFor(() => expect(closeCalls).toHaveLength(1));
    expect(screen.queryByTestId('closing-confirmation')).not.toBeInTheDocument();
    expect(await screen.findByTestId('closure-summary')).toHaveTextContent('Sin diferencia');
  });

  it('asks the summary of the selected drawer, not of any open drawer', async () => {
    await openCloseForm('1900');

    await waitFor(() =>
      expect(summaryUrls.some((url) => url.includes('drawerId=drawer-1'))).toBe(true)
    );
  });
});

describe('CashDrawerMain: with no open drawer (#315)', () => {
  beforeEach(() => {
    closeCalls = [];
    summaryUrls = [];
  });

  it('shows the summary of the last closing after a reload', async () => {
    scenario = { open: [], lastClosed: [closedDrawerFromList], totalCash: 0 };
    installFetch();

    render(<CashDrawerMain tenantId="tenant-1" />);

    const summary = await screen.findByTestId('closure-summary');
    expect(summary).toHaveTextContent('$750');
    expect(summary).toHaveTextContent('$760');
    expect(summary).toHaveTextContent('Sobrante');
    expect(summary).toHaveTextContent('Luis');
    expect(screen.getByText('No hay caja abierta')).toBeInTheDocument();
  });

  it('shows no summary when the clinic has never closed a drawer', async () => {
    scenario = { open: [], lastClosed: [], totalCash: 0 };
    installFetch();

    render(<CashDrawerMain tenantId="tenant-1" />);

    expect(await screen.findByText('No hay caja abierta')).toBeInTheDocument();
    expect(screen.queryByTestId('closure-summary')).not.toBeInTheDocument();
  });
});
