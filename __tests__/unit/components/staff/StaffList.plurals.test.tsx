/**
 * #306: counts read "1 citas", "1 historiales", "1 ventas".
 */
import { render, screen } from '@testing-library/react';
import StaffList from '@/components/staff/StaffList';

jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const member = (id: string, name: string, count: number) => ({
  id,
  name,
  position: 'VETERINARIAN',
  isActive: true,
  userId: 'kp_1',
  invitation: null,
  createdAt: new Date('2026-01-01T12:00:00Z'),
  updatedAt: new Date('2026-01-01T12:00:00Z'),
  _count: { appointments: count, medicalHistories: count, medicalOrders: 0, Sale: count },
});

describe('StaffList counts', () => {
  beforeEach(() => {
    global.fetch = jest.fn(() => new Promise(() => {})) as unknown as typeof fetch;
  });

  it('uses the singular for one and the plural otherwise', () => {
    render(
      <StaffList
        initialStaff={[member('a', 'Ana', 1), member('b', 'Beto', 0), member('c', 'Carla', 3)]}
        pagination={{ total: 3, page: 1, limit: 20, totalPages: 1 }}
      />
    );

    expect(screen.getByText('1 cita')).toBeInTheDocument();
    expect(screen.getByText('1 historial')).toBeInTheDocument();
    expect(screen.getByText('1 venta')).toBeInTheDocument();
    expect(screen.getByText('0 citas')).toBeInTheDocument();
    expect(screen.getByText('3 historiales')).toBeInTheDocument();
    expect(screen.getByText('3 ventas')).toBeInTheDocument();
    expect(screen.queryByText('1 citas')).not.toBeInTheDocument();
  });
});
