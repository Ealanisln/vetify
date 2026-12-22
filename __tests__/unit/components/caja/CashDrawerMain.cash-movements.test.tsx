import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { toast } from 'sonner';
import { CashDrawerMain } from '@/components/caja/CashDrawerMain';

// Refs #314: cash in and cash out on the open drawer.
// Refs #330 (review follow-ups) and #317 (app notices instead of alert()).

jest.mock('@/components/providers/LocationProvider', () => ({
  useLocation: () => ({ currentLocation: null, isAllLocations: true }),
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn() },
}));

const drawer = (id: string, name: string) => ({
  id,
  status: 'OPEN',
  openedAt: new Date().toISOString(),
  initialAmount: 1000,
  openedBy: { name },
  location: null,
});

interface Summary {
  totalSales: number;
  totalCash: number;
  totalCard: number;
  transactionCount: number;
  totalCashIn?: number;
  totalCashOut?: number;
  expectedCash?: number;
}

const summary = (overrides: Partial<Summary> = {}): Summary => ({
  totalSales: 928,
  totalCash: 928,
  totalCard: 0,
  transactionCount: 3,
  totalCashIn: 0,
  totalCashOut: 0,
  expectedCash: 1928,
  ...overrides,
});

interface Scenario {
  open: unknown[];
  summaries: Record<string, Summary>;
  openResponse: { status: number; body: unknown };
  movementResponse: { status: number; body: unknown };
}

let scenario: Scenario;
let closeCalls: Array<Record<string, unknown>>;
let openCalls: Array<Record<string, unknown>>;
let movementCalls: Array<Record<string, unknown>>;
let summaryUrls: string[];

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

function installFetch() {
  global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);

    if (url.startsWith('/api/caja/close')) {
      closeCalls.push(JSON.parse(String(init?.body)));
      scenario = { ...scenario, open: [] };
      return jsonResponse({});
    }

    if (url.startsWith('/api/caja/open')) {
      openCalls.push(JSON.parse(String(init?.body)));
      const { status, body } = scenario.openResponse;
      if (status === 201) scenario = { ...scenario, open: [drawer('drawer-1', 'Ana')] };
      return jsonResponse(body, status);
    }

    if (url.startsWith('/api/caja/transactions') && init?.method === 'POST') {
      movementCalls.push(JSON.parse(String(init?.body)));
      return jsonResponse(scenario.movementResponse.body, scenario.movementResponse.status);
    }

    if (url.startsWith('/api/caja/transactions')) {
      summaryUrls.push(url);
      const drawerId = new URL(url, 'http://localhost').searchParams.get('drawerId') || '';
      const found = scenario.summaries[drawerId];
      return found ? jsonResponse(found) : jsonResponse({}, 500);
    }

    if (url.startsWith('/api/staff')) {
      return jsonResponse({ staff: [{ id: 'staff-1', name: 'Luis', position: 'RECEPTIONIST' }] });
    }

    if (url.startsWith('/api/caja?')) {
      return jsonResponse({ drawers: url.includes('status=CLOSED') ? [] : scenario.open });
    }

    return jsonResponse({}, 404);
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  window.alert = jest.fn();
  scenario = {
    open: [drawer('drawer-1', 'Ana')],
    summaries: { 'drawer-1': summary() },
    openResponse: { status: 201, body: {} },
    movementResponse: { status: 201, body: { id: 'movement-1', balance: 1728 } },
  };
  closeCalls = [];
  openCalls = [];
  movementCalls = [];
  summaryUrls = [];
  installFetch();
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function renderOpenDrawer(props: Partial<React.ComponentProps<typeof CashDrawerMain>> = {}) {
  render(<CashDrawerMain tenantId="tenant-1" {...props} />);
  await screen.findByRole('button', { name: /Cerrar Caja/ });
  await waitFor(() => expect(summaryUrls.some((url) => url.includes('drawerId=drawer-1'))).toBe(true));
}

async function openCloseForm() {
  fireEvent.click(screen.getByRole('button', { name: /Cerrar Caja/ }));
  await screen.findByText(/Efectivo esperado:/);
}

const typeCount = (value: string) =>
  fireEvent.change(screen.getByLabelText('Efectivo contado en caja'), { target: { value } });

describe('CashDrawerMain: closing amounts (#330 follow-ups)', () => {
  it('shows the expected cash with two decimals', async () => {
    await renderOpenDrawer();
    await openCloseForm();

    expect(screen.getByText(/Efectivo esperado:/).parentElement).toHaveTextContent('$1,928.00');
    expect(screen.getByText(/Inicial: \$1,000\.00/)).toHaveTextContent(
      'Ventas en efectivo: $928.00'
    );
  });

  it('counts cash in and cash out in the expected cash', async () => {
    scenario.summaries['drawer-1'] = summary({
      totalCashIn: 100,
      totalCashOut: 250,
      expectedCash: 1778,
    });
    await renderOpenDrawer();
    await openCloseForm();

    expect(screen.getByText(/Efectivo esperado:/).parentElement).toHaveTextContent('$1,778.00');
    const breakdown = screen.getByText(/Inicial: \$1,000\.00/);
    expect(breakdown).toHaveTextContent('Entradas: $100.00');
    expect(breakdown).toHaveTextContent('Salidas: $250.00');
  });

  it('refetches the expected cash when the close form opens', async () => {
    await renderOpenDrawer();
    const requestsBefore = summaryUrls.length;

    // A sale came in after the screen loaded
    scenario.summaries['drawer-1'] = summary({ totalCash: 1128, expectedCash: 2128 });
    fireEvent.click(screen.getByRole('button', { name: /Cerrar Caja/ }));

    await waitFor(() =>
      expect(screen.getByText(/Efectivo esperado:/).parentElement).toHaveTextContent('$2,128.00')
    );
    expect(summaryUrls.length).toBeGreaterThan(requestsBefore);
  });

  it('refetches the expected cash before deciding whether to confirm', async () => {
    await renderOpenDrawer();
    await openCloseForm();
    typeCount('1928');
    expect(await screen.findByTestId('closing-difference')).toHaveTextContent('Sin diferencia');

    // A withdrawal was registered from another device while the form was open
    scenario.summaries['drawer-1'] = summary({ totalCashOut: 200, expectedCash: 1728 });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Cierre' }));

    const confirmation = await screen.findByTestId('closing-confirmation');
    expect(confirmation).toHaveTextContent('sobrante de $200.00');
    expect(confirmation).toHaveTextContent('Esperado: $1,728.00');
    expect(closeCalls).toHaveLength(0);
  });

  it('asks for confirmation when the expected cash cannot be refreshed', async () => {
    await renderOpenDrawer();
    await openCloseForm();
    typeCount('1928');

    delete scenario.summaries['drawer-1'];
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Cierre' }));

    const confirmation = await screen.findByTestId('closing-confirmation');
    expect(confirmation).toHaveTextContent('No se pudo comparar contra el efectivo esperado');
    expect(closeCalls).toHaveLength(0);
  });

  it('still closes in one step when the refreshed count matches', async () => {
    await renderOpenDrawer();
    await openCloseForm();
    typeCount('1928');

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Cierre' }));

    await waitFor(() => expect(closeCalls).toHaveLength(1));
    expect(closeCalls[0]).toMatchObject({ drawerId: 'drawer-1', finalAmount: 1928 });
  });

  it('resets the count and the confirmation when another drawer is selected', async () => {
    scenario.open = [drawer('drawer-1', 'Ana'), drawer('drawer-2', 'Beto')];
    scenario.summaries['drawer-2'] = summary({ totalCash: 50, totalSales: 50, expectedCash: 1050 });
    await renderOpenDrawer();
    await openCloseForm();
    typeCount('1900');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Cierre' }));
    await screen.findByTestId('closing-confirmation');

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'drawer-2' } });

    await waitFor(() =>
      expect(screen.queryByTestId('closing-confirmation')).not.toBeInTheDocument()
    );
    expect(screen.getByLabelText('Efectivo contado en caja')).toHaveValue(null);
    await waitFor(() =>
      expect(screen.getByText(/Efectivo esperado:/).parentElement).toHaveTextContent('$1,050.00')
    );
    expect(screen.queryByTestId('closing-difference')).not.toBeInTheDocument();
  });
});

describe('CashDrawerMain: opening (#330 follow-ups, #317)', () => {
  beforeEach(() => {
    scenario.open = [];
  });

  async function fillOpenForm(amount: string) {
    render(<CashDrawerMain tenantId="tenant-1" />);
    fireEvent.click(await screen.findByRole('button', { name: /Abrir Caja/ }));
    fireEvent.change(screen.getByLabelText('Monto inicial en efectivo'), {
      target: { value: amount },
    });
    await screen.findByRole('option', { name: /Luis/ });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Apertura' }));
  }

  it('shows the message of the server when the drawer cannot be opened', async () => {
    scenario.openResponse = {
      status: 409,
      body: {
        error: 'Ya hay una caja abierta en esta ubicación. Ciérrala antes de abrir otra.',
        code: 'DRAWER_ALREADY_OPEN',
      },
    };

    await fillOpenForm('500');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ya hay una caja abierta en esta ubicación. Ciérrala antes de abrir otra.'
    );
    expect(window.alert).not.toHaveBeenCalled();
    // The form stays open so the amount is not lost
    expect(screen.getByLabelText('Monto inicial en efectivo')).toHaveValue(500);
  });

  it('falls back to a generic message when the server gives none', async () => {
    scenario.openResponse = { status: 500, body: {} };

    await fillOpenForm('500');

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo abrir la caja');
  });

  it('warns with the app notice, not alert(), about an invalid opening amount', async () => {
    await fillOpenForm('-5');

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Ingresa un monto inicial válido'));
    expect(window.alert).not.toHaveBeenCalled();
    expect(openCalls).toHaveLength(0);
  });

  it('tells when the chosen cashier was not assigned', async () => {
    scenario.openResponse = {
      status: 201,
      body: { id: 'drawer-1', shift: null, shiftNotice: 'La caja se abrió sin cajero responsable.' },
    };

    await fillOpenForm('500');

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith('La caja se abrió sin cajero responsable.')
    );
    expect(openCalls[0]).toMatchObject({ staffId: 'staff-1', initialAmount: 500 });
  });

  it('reports the opening to the page so the summary cards refresh', async () => {
    const onDrawerActivity = jest.fn();
    render(<CashDrawerMain tenantId="tenant-1" onDrawerActivity={onDrawerActivity} />);
    fireEvent.click(await screen.findByRole('button', { name: /Abrir Caja/ }));
    await screen.findByRole('option', { name: /Luis/ });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Apertura' }));

    await waitFor(() => expect(onDrawerActivity).toHaveBeenCalledTimes(1));
  });
});

describe('CashDrawerMain: cash in and cash out (#314)', () => {
  const fillMovement = (amount: string, reason: string) => {
    fireEvent.change(screen.getByLabelText('Monto'), { target: { value: amount } });
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: reason } });
  };

  it('registers a withdrawal with amount and reason on the selected drawer', async () => {
    const onDrawerActivity = jest.fn();
    await renderOpenDrawer({ onDrawerActivity });

    fireEvent.click(screen.getByRole('button', { name: 'Registrar salida' }));
    const form = await screen.findByTestId('cash-movement-form');
    expect(form).toHaveTextContent('Salida de efectivo');
    expect(form).toHaveTextContent('Efectivo en caja: $1,928.00');

    fillMovement('200', '  Pago a proveedor ');
    scenario.summaries['drawer-1'] = summary({ totalCashOut: 200, expectedCash: 1728 });
    fireEvent.click(within(form).getByRole('button', { name: 'Registrar salida' }));

    await waitFor(() => expect(movementCalls).toHaveLength(1));
    expect(movementCalls[0]).toEqual({
      drawerId: 'drawer-1',
      type: 'WITHDRAWAL',
      amount: 200,
      reason: 'Pago a proveedor',
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Salida de efectivo registrada'));
    await waitFor(() => expect(onDrawerActivity).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('cash-movement-form')).not.toBeInTheDocument();

    // The close now expects the cash without the withdrawal
    await openCloseForm();
    await waitFor(() =>
      expect(screen.getByText(/Efectivo esperado:/).parentElement).toHaveTextContent('$1,728.00')
    );
  });

  it('registers a cash entry', async () => {
    await renderOpenDrawer();

    fireEvent.click(screen.getByRole('button', { name: 'Registrar entrada' }));
    const form = await screen.findByTestId('cash-movement-form');
    fillMovement('150.50', 'Cambio de fondo');
    fireEvent.click(within(form).getByRole('button', { name: 'Registrar entrada' }));

    await waitFor(() => expect(movementCalls).toHaveLength(1));
    expect(movementCalls[0]).toEqual({
      drawerId: 'drawer-1',
      type: 'DEPOSIT',
      amount: 150.5,
      reason: 'Cambio de fondo',
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Entrada de efectivo registrada'));
  });

  it.each([
    ['0', 'Pago', 'El monto debe ser mayor a cero'],
    ['-20', 'Pago', 'El monto debe ser mayor a cero'],
    ['', 'Pago', 'El monto debe ser mayor a cero'],
    ['10.555', 'Pago', 'El monto no puede tener más de dos decimales'],
    ['50', '   ', 'Escribe el motivo del movimiento'],
  ])('does not send the amount %p with the reason %p', async (amount, reason, message) => {
    await renderOpenDrawer();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar salida' }));
    const form = await screen.findByTestId('cash-movement-form');

    fillMovement(amount, reason);
    fireEvent.click(within(form).getByRole('button', { name: 'Registrar salida' }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(message);
    expect(movementCalls).toHaveLength(0);
  });

  it('does not send a withdrawal larger than the cash in the drawer', async () => {
    await renderOpenDrawer();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar salida' }));
    const form = await screen.findByTestId('cash-movement-form');

    fillMovement('1928.01', 'Retiro');
    fireEvent.click(within(form).getByRole('button', { name: 'Registrar salida' }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'No se puede retirar $1,928.01: en la caja hay $1,928.00.'
    );
    expect(movementCalls).toHaveLength(0);
  });

  it('does not limit a cash entry by the cash in the drawer', async () => {
    await renderOpenDrawer();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar entrada' }));
    const form = await screen.findByTestId('cash-movement-form');

    fillMovement('5000', 'Fondo');
    fireEvent.click(within(form).getByRole('button', { name: 'Registrar entrada' }));

    await waitFor(() => expect(movementCalls).toHaveLength(1));
  });

  it('shows the reason the server rejected the movement and keeps the form', async () => {
    scenario.movementResponse = {
      status: 400,
      body: {
        error: 'No se puede retirar $200.00: en la caja hay $150.00.',
        code: 'INSUFFICIENT_CASH',
      },
    };
    await renderOpenDrawer();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar salida' }));
    const form = await screen.findByTestId('cash-movement-form');

    fillMovement('200', 'Retiro');
    fireEvent.click(within(form).getByRole('button', { name: 'Registrar salida' }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'No se puede retirar $200.00: en la caja hay $150.00.'
    );
    expect(screen.getByLabelText('Monto')).toHaveValue(200);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('disables both actions for a role that cannot operate the drawer', async () => {
    await renderOpenDrawer({ canOperate: false });

    expect(screen.getByRole('button', { name: 'Registrar entrada' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Registrar salida' })).toBeDisabled();
  });

  it('offers no cash movements while the drawer is closed', async () => {
    scenario.open = [];
    render(<CashDrawerMain tenantId="tenant-1" />);

    await screen.findByRole('button', { name: /Abrir Caja/ });
    expect(screen.queryByRole('button', { name: 'Registrar salida' })).not.toBeInTheDocument();
  });
});
