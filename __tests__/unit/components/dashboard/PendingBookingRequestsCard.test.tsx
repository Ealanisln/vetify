/**
 * @jest-environment jsdom
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PendingBookingRequestsCard } from '@/components/dashboard/PendingBookingRequestsCard';
import type { BookingRequestItem } from '@/lib/booking-requests';

const requests: BookingRequestItem[] = [
  {
    id: 'req-1',
    customerName: 'Juan García',
    customerPhone: '55 1234 5678',
    customerEmail: 'juan@example.com',
    petName: 'Firulais',
    service: 'Consulta general',
    requestedFor: 'lun 28 dic, 19:30',
    receivedAt: '21 dic, 16:40',
    notes: 'Cojea de una pata',
    reviewNotes: null,
  },
  {
    id: 'req-2',
    customerName: 'María Pérez',
    customerPhone: null,
    customerEmail: null,
    petName: 'Luna',
    service: null,
    requestedFor: null,
    receivedAt: '20 dic, 09:05',
    notes: null,
    reviewNotes: null,
  },
];

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('PendingBookingRequestsCard', () => {
  it('renders nothing when there are no pending requests', () => {
    const { container } = render(<PendingBookingRequestsCard count={0} requests={[]} canManage />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows the counter and each request with contact, pet, date and notes', () => {
    render(<PendingBookingRequestsCard count={2} requests={requests} canManage />);

    expect(screen.getByRole('heading', { name: 'Solicitudes de cita pendientes' })).toBeInTheDocument();
    expect(screen.getByTestId('pending-booking-requests-count')).toHaveTextContent('2');

    const first = screen.getByTestId('booking-request-req-1');
    expect(within(first).getByText('Juan García')).toBeInTheDocument();
    expect(within(first).getByRole('link', { name: '55 1234 5678' })).toHaveAttribute('href', 'tel:5512345678');
    expect(within(first).getByText('juan@example.com')).toBeInTheDocument();
    expect(within(first).getByText(/Firulais/)).toBeInTheDocument();
    expect(within(first).getByText(/lun 28 dic, 19:30/)).toBeInTheDocument();
    expect(within(first).getByText(/Cojea de una pata/)).toBeInTheDocument();

    const second = screen.getByTestId('booking-request-req-2');
    expect(within(second).getByText(/Sin fecha preferida/)).toBeInTheDocument();
  });

  it('says how many more are waiting beyond the ones listed', () => {
    render(<PendingBookingRequestsCard count={9} requests={requests} canManage />);

    expect(screen.getByText('y 7 más')).toBeInTheDocument();
  });

  it('marks a request as attended and takes it off the list', async () => {
    render(<PendingBookingRequestsCard count={2} requests={requests} canManage />);

    await userEvent.click(screen.getByRole('button', { name: 'Marcar como atendida la solicitud de Juan García' }));

    await waitFor(() => expect(screen.queryByTestId('booking-request-req-1')).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/appointment-requests/req-1',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ action: 'attend' }) })
    );
    expect(screen.getByTestId('pending-booking-requests-count')).toHaveTextContent('1');
  });

  it('discards a request', async () => {
    render(<PendingBookingRequestsCard count={2} requests={requests} canManage />);

    await userEvent.click(screen.getByRole('button', { name: 'Descartar la solicitud de María Pérez' }));

    await waitFor(() => expect(screen.queryByTestId('booking-request-req-2')).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/appointment-requests/req-2',
      expect.objectContaining({ body: JSON.stringify({ action: 'discard' }) })
    );
  });

  it('hides the block once the last request is resolved', async () => {
    const { container } = render(<PendingBookingRequestsCard count={1} requests={[requests[0]]} canManage />);

    await userEvent.click(screen.getByRole('button', { name: /Descartar/ }));

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('keeps the request and explains when the action fails', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ success: false, error: 'No tienes permiso para gestionar solicitudes de cita' }) });
    render(<PendingBookingRequestsCard count={2} requests={requests} canManage />);

    await userEvent.click(screen.getByRole('button', { name: 'Descartar la solicitud de Juan García' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para gestionar solicitudes de cita');
    expect(screen.getByTestId('booking-request-req-1')).toBeInTheDocument();
  });

  it('offers no actions to someone who cannot edit appointments', () => {
    render(<PendingBookingRequestsCard count={2} requests={requests} canManage={false} />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Juan García')).toBeInTheDocument();
  });
});
