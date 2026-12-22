import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CustomerDetail } from '@/components/customers/CustomerDetail';

// Refs #317: the customer file had Información, Mascotas and Citas Recientes
// but never showed the customer's purchases, although the data was loaded.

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

jest.mock('@/components/sales/SaleDetailModal', () => ({
  SaleDetailModal: ({ saleId, open }: { saleId: string | null; open: boolean }) =>
    open ? <div data-testid="sale-detail-modal">{saleId}</div> : null,
}));

const customer = (sales?: unknown[]) => ({
  id: 'customer-1',
  name: 'Carla Méndez',
  isActive: true,
  createdAt: '2026-01-10T18:00:00.000Z',
  pets: [],
  appointments: [],
  ...(sales && { sales }),
});

const sale = (overrides: Record<string, unknown> = {}) => ({
  id: 'sale-1',
  saleNumber: 'V-20261220-0001',
  total: 1190,
  createdAt: '2026-12-20T18:00:00.000Z',
  status: 'COMPLETED',
  ...overrides,
});

const renderDetail = (sales?: unknown[]) =>
  render(
    <CustomerDetail
      customer={customer(sales) as never}
      onUpdate={jest.fn()}
      onArchive={jest.fn()}
    />
  );

describe('CustomerDetail: purchases (#317)', () => {
  it('lists the purchases of the customer with number, date, total and status', () => {
    renderDetail([sale(), sale({ id: 'sale-2', saleNumber: 'V-20261218-0007', total: '250.5', status: 'REFUNDED' })]);

    const section = screen.getByTestId('customer-sales');
    expect(within(section).getByRole('heading', { name: 'Compras Recientes' })).toBeInTheDocument();

    const rows = within(section).getAllByRole('button');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('V-20261220-0001');
    expect(rows[0]).toHaveTextContent('$1,190.00');
    expect(rows[0]).toHaveTextContent('20 de diciembre de 2026');
    expect(rows[0]).toHaveTextContent('Completada');
    // Decimals arrive as strings from some endpoints
    expect(rows[1]).toHaveTextContent('$250.50');
    expect(rows[1]).toHaveTextContent('Reembolsada');
  });

  it('opens the sale, where the ticket can be printed again', () => {
    renderDetail([sale()]);
    expect(screen.queryByTestId('sale-detail-modal')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Ver venta V-20261220-0001/ }));

    expect(screen.getByTestId('sale-detail-modal')).toHaveTextContent('sale-1');
  });

  it('shows at most five purchases', () => {
    renderDetail(
      Array.from({ length: 8 }, (_, index) =>
        sale({ id: `sale-${index}`, saleNumber: `V-000${index}` })
      )
    );

    expect(within(screen.getByTestId('customer-sales')).getAllByRole('button')).toHaveLength(5);
  });

  it.each([[[]], [undefined]])('says there are no purchases for %p', (sales) => {
    renderDetail(sales as unknown[] | undefined);

    expect(within(screen.getByTestId('customer-sales')).getByText('Sin compras registradas')).toBeInTheDocument();
  });

  it('falls back to a generic label for a sale without number', () => {
    renderDetail([sale({ saleNumber: undefined })]);

    expect(screen.getByRole('button', { name: /Ver venta/ })).toHaveTextContent('Venta');
  });
});
