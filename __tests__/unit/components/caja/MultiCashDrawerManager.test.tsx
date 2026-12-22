import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MultiCashDrawerManager } from '@/components/caja/MultiCashDrawerManager';

// Refs #315: the Gestión tab showed a shortage as "$-28" and a matching
// count as "+$0 (sobrante)".

jest.mock('@/components/providers/LocationProvider', () => ({
  useLocation: () => ({ currentLocation: null, isAllLocations: true }),
}));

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
