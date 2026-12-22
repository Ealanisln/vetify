import { render, screen } from '@testing-library/react';
import NewAppointmentClient from '@/app/dashboard/appointments/new/NewAppointmentClient';

let searchParams = new URLSearchParams();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => searchParams,
}));

jest.mock('@/hooks/useAppointments', () => ({
  useAppointments: () => ({ createAppointment: jest.fn() }),
}));

// The real form (with its slot validation) is reused; only its props matter here
const formProps = jest.fn();
jest.mock('@/components/appointments/AppointmentForm', () => ({
  AppointmentForm: (props: { initialData?: Record<string, unknown> }) => {
    formProps(props);
    return <div data-testid="appointment-form" />;
  },
}));

const customers = [{ id: 'customer-1', name: 'Ana López', email: null, phone: null }];
const pets = [{ id: 'pet-1', name: 'Firulais', species: 'DOG', breed: null, customerId: 'customer-1' }];

describe('NewAppointmentClient', () => {
  beforeEach(() => formProps.mockClear());

  it('prefills customer, pet and the suggested reason from the URL (follow-up from a medical record)', () => {
    searchParams = new URLSearchParams({
      customerId: 'customer-1',
      petId: 'pet-1',
      reason: 'Seguimiento: Control rutinario',
    });

    render(<NewAppointmentClient customers={customers} pets={pets} staff={[]} />);

    expect(formProps).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialData: { customerId: 'customer-1', petId: 'pet-1', reason: 'Seguimiento: Control rutinario' },
      })
    );
    // No time is prefilled: the user still has to pick a slot
    expect(formProps.mock.lastCall[0].initialData).not.toHaveProperty('dateTime');
    expect(screen.getByText(/Creando cita para Ana López/)).toBeInTheDocument();
  });

  it('keeps working without a reason', () => {
    searchParams = new URLSearchParams({ customerId: 'customer-1', petId: 'pet-1' });

    render(<NewAppointmentClient customers={customers} pets={pets} staff={[]} />);

    expect(formProps.mock.lastCall[0].initialData).toEqual({ customerId: 'customer-1', petId: 'pet-1' });
  });

  it('says the pet is preselected only when it is', () => {
    searchParams = new URLSearchParams({ customerId: 'customer-1' });

    render(<NewAppointmentClient customers={customers} pets={pets} staff={[]} />);

    expect(screen.queryByText(/la mascota ya están preseleccionados/)).not.toBeInTheDocument();
    expect(screen.getByText(/El cliente ya está preseleccionado/)).toBeInTheDocument();
  });

  it('warns that the customer has no pets and links to register one (#302)', () => {
    searchParams = new URLSearchParams({ customerId: 'customer-2' });
    const withPetless = [...customers, { id: 'customer-2', name: 'Luis Soto', email: null, phone: null }];

    render(<NewAppointmentClient customers={withPetless} pets={pets} staff={[]} />);

    expect(screen.queryByText(/ya están preseleccionados/)).not.toBeInTheDocument();
    expect(screen.getByText(/Luis Soto aún no tiene mascotas registradas/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Registrar mascota' })).toHaveAttribute(
      'href',
      '/dashboard/pets/new?customerId=customer-2'
    );
  });
});
