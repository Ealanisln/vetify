/**
 * @jest-environment jsdom
 *
 * Browser pass of 22/Dec/2026: "Iniciar Turno" did not close with Escape and
 * its close button (the X) had no accessible name. "Terminar Turno" and
 * "Entregar Turno" share the same markup.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { StartShiftDialog } from '@/components/caja/shifts/StartShiftDialog';
import { EndShiftDialog } from '@/components/caja/shifts/EndShiftDialog';
import { HandoffDialog } from '@/components/caja/shifts/HandoffDialog';

const shift = {
  id: 'shift-1',
  startingBalance: 500,
  cashierId: 'staff-1',
  cashier: { id: 'staff-1', name: 'Ana López' },
};

let resolveShiftPost: ((value: unknown) => void) | null;

function jsonResponse(body: unknown, ok = true) {
  return Promise.resolve({ ok, json: () => Promise.resolve(body) });
}

beforeEach(() => {
  resolveShiftPost = null;
  global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/caja/shifts' && init?.method === 'POST') {
      return new Promise((resolve) => {
        resolveShiftPost = resolve;
      });
    }
    if (url.startsWith('/api/caja/shifts/')) {
      return jsonResponse({ summary: { totalIncome: 0, totalExpenses: 0, netTotal: 0, expectedBalance: 500, transactionCount: 0 } });
    }
    if (url.startsWith('/api/caja/shifts')) return jsonResponse({ shifts: [] });
    if (url.startsWith('/api/caja')) {
      return jsonResponse({ drawers: [{ id: 'd1', status: 'OPEN', openedAt: '2026-12-22T15:00:00.000Z', initialAmount: 500 }] });
    }
    if (url.startsWith('/api/staff')) {
      return jsonResponse({
        staff: [
          { id: 'staff-1', name: 'Ana López', position: 'RECEPTIONIST', isActive: true },
          { id: 'staff-2', name: 'Luis Pérez', position: 'RECEPTIONIST', isActive: true },
        ],
      });
    }
    return jsonResponse({}, false);
  }) as unknown as typeof fetch;
});

const dialogs = [
  {
    title: 'Iniciar Turno',
    renderDialog: (onClose: () => void, open = true) =>
      render(<StartShiftDialog open={open} onClose={onClose} onShiftStarted={jest.fn()} tenantId="tenant-1" />),
  },
  {
    title: 'Terminar Turno',
    renderDialog: (onClose: () => void, open = true) =>
      render(<EndShiftDialog open={open} shift={shift} onClose={onClose} onShiftEnded={jest.fn()} />),
  },
  {
    title: 'Entregar Turno',
    renderDialog: (onClose: () => void, open = true) =>
      render(<HandoffDialog open={open} shift={shift} onClose={onClose} onHandoffComplete={jest.fn()} />),
  },
];

describe.each(dialogs)('shift dialog "$title"', ({ title, renderDialog }) => {
  it('is a modal dialog named after its title', async () => {
    renderDialog(jest.fn());

    const dialog = await screen.findByRole('dialog', { name: title });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('names its close button', async () => {
    const onClose = jest.fn();
    renderDialog(onClose);

    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes with Escape', async () => {
    const onClose = jest.fn();
    renderDialog(onClose);
    await screen.findByRole('heading', { name: title });

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores Escape while it is closed', () => {
    const onClose = jest.fn();
    renderDialog(onClose, false);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('shift dialog "Iniciar Turno" while saving', () => {
  it('does not close with Escape until the request settles', async () => {
    const onClose = jest.fn();
    render(<StartShiftDialog open onClose={onClose} onShiftStarted={jest.fn()} tenantId="tenant-1" />);

    // The only open drawer is preselected; the second select is the cashier
    const cashier = (await screen.findAllByRole('combobox'))[1];
    fireEvent.change(cashier, { target: { value: 'staff-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar Turno' }));
    await waitFor(() => expect(resolveShiftPost).not.toBeNull());

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
  });
});
