import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NewCustomerForm } from '@/components/customers/NewCustomerForm';

// Mock next/navigation
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    back: mockBack,
  }),
}));

// Mock LocationSelector
jest.mock('@/components/locations/LocationSelector', () => ({
  __esModule: true,
  default: ({ value, onChange }: { value: string; onChange: (id: string) => void }) => (
    <div data-testid="location-selector">
      <select
        data-testid="location-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Seleccionar ubicación</option>
        <option value="location-1">Location 1</option>
      </select>
    </div>
  ),
}));

// Mock theme utilities
jest.mock('@/utils/theme-colors', () => ({
  getThemeClasses: () => '',
}));

// Mock toast - define inline to avoid hoisting issues
jest.mock('sonner', () => ({
  toast: {
    error: jest.fn(),
    success: jest.fn(),
  },
}));

// Get reference to mocked toast for assertions
import { toast as mockToast } from 'sonner';
const mockedToast = mockToast as jest.Mocked<typeof mockToast>;

// Mock fetch
global.fetch = jest.fn();
const mockFetch = fetch as jest.MockedFunction<typeof fetch>;

describe('NewCustomerForm', () => {
  const defaultProps = {
    tenantId: 'tenant-123',
  };

  beforeEach(() => {
    jest.resetAllMocks();
  });

  describe('Form Rendering', () => {
    it('should render customer information section', () => {
      render(<NewCustomerForm {...defaultProps} />);

      expect(screen.getByText('Información del Cliente')).toBeInTheDocument();
    });

    it('should render all customer form fields', () => {
      render(<NewCustomerForm {...defaultProps} />);

      expect(screen.getByText('Nombre Completo *')).toBeInTheDocument();
      // Email and Teléfono appear as both labels and options, so look for the labels specifically
      expect(screen.getAllByText('Email').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('Teléfono').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('Método de Contacto Preferido')).toBeInTheDocument();
      expect(screen.getByText('Dirección')).toBeInTheDocument();
      expect(screen.getByText('Notas')).toBeInTheDocument();
    });

    it('should render pets section with empty state', () => {
      render(<NewCustomerForm {...defaultProps} />);

      expect(screen.getByText('Mascotas del Cliente')).toBeInTheDocument();
      expect(screen.getByText('No hay mascotas agregadas')).toBeInTheDocument();
      expect(screen.getByText('Puedes agregar mascotas después de crear el cliente')).toBeInTheDocument();
    });

    it('should render submit and cancel buttons', () => {
      render(<NewCustomerForm {...defaultProps} />);

      expect(screen.getByRole('button', { name: 'Crear Cliente' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
    });

    it('should render add pet button', () => {
      render(<NewCustomerForm {...defaultProps} />);

      // Button has different text for desktop/mobile
      const buttons = screen.getAllByRole('button');
      const addPetButton = buttons.find(btn =>
        btn.textContent?.includes('Agregar Mascota') || btn.textContent?.includes('Agregar')
      );
      expect(addPetButton).toBeDefined();
    });

    it('should render LocationSelector', () => {
      render(<NewCustomerForm {...defaultProps} />);

      expect(screen.getByTestId('location-selector')).toBeInTheDocument();
    });
  });

  describe('Customer Form Field Updates', () => {
    it('should update name field', () => {
      render(<NewCustomerForm {...defaultProps} />);

      const inputs = document.querySelectorAll('input[type="text"]');
      const nameInput = inputs[0]; // First text input is name

      fireEvent.change(nameInput, { target: { value: 'Juan Pérez' } });

      expect(nameInput).toHaveValue('Juan Pérez');
    });

    it('should update email field', () => {
      render(<NewCustomerForm {...defaultProps} />);

      const emailInput = document.querySelector('input[type="email"]') as HTMLInputElement;

      fireEvent.change(emailInput, { target: { value: 'juan@test.com' } });

      expect(emailInput).toHaveValue('juan@test.com');
    });

    it('should update phone field', () => {
      render(<NewCustomerForm {...defaultProps} />);

      const phoneInput = document.querySelector('input[type="tel"]') as HTMLInputElement;

      fireEvent.change(phoneInput, { target: { value: '+52 55 1234 5678' } });

      expect(phoneInput).toHaveValue('+52 55 1234 5678');
    });

    it('should update contact method', () => {
      render(<NewCustomerForm {...defaultProps} />);

      const contactMethodSelect = screen.getAllByRole('combobox')[0];

      fireEvent.change(contactMethodSelect, { target: { value: 'email' } });

      expect(contactMethodSelect).toHaveValue('email');
    });

    it('should update notes textarea', () => {
      render(<NewCustomerForm {...defaultProps} />);

      const notesTextarea = document.querySelector('textarea') as HTMLTextAreaElement;

      fireEvent.change(notesTextarea, { target: { value: 'Cliente frecuente' } });

      expect(notesTextarea).toHaveValue('Cliente frecuente');
    });
  });

  describe('Pet Management', () => {
    it('should add pet when add button clicked', () => {
      render(<NewCustomerForm {...defaultProps} />);

      // Find and click add pet button
      const buttons = screen.getAllByRole('button');
      const addPetButton = buttons.find(btn =>
        btn.textContent?.includes('Agregar Mascota') || btn.textContent?.includes('Agregar')
      );
      fireEvent.click(addPetButton!);

      // Should show pet form
      expect(screen.getByText('Mascota #1')).toBeInTheDocument();
      expect(screen.queryByText('No hay mascotas agregadas')).not.toBeInTheDocument();
    });

    it('should add multiple pets', () => {
      render(<NewCustomerForm {...defaultProps} />);

      const buttons = screen.getAllByRole('button');
      const addPetButton = buttons.find(btn =>
        btn.textContent?.includes('Agregar Mascota') || btn.textContent?.includes('Agregar')
      );

      // Add two pets
      fireEvent.click(addPetButton!);
      fireEvent.click(addPetButton!);

      expect(screen.getByText('Mascota #1')).toBeInTheDocument();
      expect(screen.getByText('Mascota #2')).toBeInTheDocument();
    });

    it('should remove pet when remove button clicked', () => {
      render(<NewCustomerForm {...defaultProps} />);

      // Add a pet first
      const buttons = screen.getAllByRole('button');
      const addPetButton = buttons.find(btn =>
        btn.textContent?.includes('Agregar Mascota') || btn.textContent?.includes('Agregar')
      );
      fireEvent.click(addPetButton!);

      expect(screen.getByText('Mascota #1')).toBeInTheDocument();

      // Find and click remove button (trash icon button)
      const allButtons = screen.getAllByRole('button');
      const removeButton = allButtons.find(btn =>
        btn.querySelector('svg')?.classList.contains('h-4') &&
        btn.textContent === ''
      );

      if (removeButton) {
        fireEvent.click(removeButton);
      }

      // Empty state should be back
      expect(screen.getByText('No hay mascotas agregadas')).toBeInTheDocument();
    });

    it('should update pet form fields', () => {
      render(<NewCustomerForm {...defaultProps} />);

      // Add a pet
      const buttons = screen.getAllByRole('button');
      const addPetButton = buttons.find(btn =>
        btn.textContent?.includes('Agregar Mascota') || btn.textContent?.includes('Agregar')
      );
      fireEvent.click(addPetButton!);

      // Find pet name input (the one after customer form inputs)
      const textInputs = document.querySelectorAll('input[type="text"]');
      // First text input is customer name, skip to pet inputs
      const petNameInput = Array.from(textInputs).find(input =>
        input.closest('.space-y-6 > div:last-of-type')
      ) || textInputs[textInputs.length - 3]; // Pet name, breed, microchip

      fireEvent.change(petNameInput, { target: { value: 'Max' } });

      expect(petNameInput).toHaveValue('Max');
    });

    it('should show pet form fields', () => {
      render(<NewCustomerForm {...defaultProps} />);

      // Add a pet
      const buttons = screen.getAllByRole('button');
      const addPetButton = buttons.find(btn =>
        btn.textContent?.includes('Agregar Mascota') || btn.textContent?.includes('Agregar')
      );
      fireEvent.click(addPetButton!);

      // Check for pet form labels
      expect(screen.getByText('Nombre *')).toBeInTheDocument();
      expect(screen.getByText('Especie *')).toBeInTheDocument();
      expect(screen.getByText('Raza *')).toBeInTheDocument();
      expect(screen.getByText('Fecha de Nacimiento *')).toBeInTheDocument();
      expect(screen.getByText('Género *')).toBeInTheDocument();
      expect(screen.getByText('Peso')).toBeInTheDocument();
      expect(screen.getByText('Microchip')).toBeInTheDocument();
      expect(screen.getByText('Esterilizado/Castrado')).toBeInTheDocument();
    });

    it('should show species options in pet form', () => {
      render(<NewCustomerForm {...defaultProps} />);

      // Add a pet
      const buttons = screen.getAllByRole('button');
      const addPetButton = buttons.find(btn =>
        btn.textContent?.includes('Agregar Mascota') || btn.textContent?.includes('Agregar')
      );
      fireEvent.click(addPetButton!);

      // Check species options
      expect(screen.getByText('Perro')).toBeInTheDocument();
      expect(screen.getByText('Gato')).toBeInTheDocument();
      expect(screen.getByText('Ave')).toBeInTheDocument();
      expect(screen.getByText('Conejo')).toBeInTheDocument();
      expect(screen.getByText('Reptil')).toBeInTheDocument();
    });
  });

  describe('Form Submission', () => {
    it('should submit customer without pets', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'customer-123' }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      // Fill customer name (required)
      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan Pérez' } });

      // Submit
      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith('/api/customers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('"name":"Juan Pérez"'),
        });
      });
    });

    it('should submit customer with pets', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: 'customer-123' }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ pet: { id: 'pet-123', name: 'Max' } }),
        } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      // Fill customer name
      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan Pérez' } });

      // Add a pet
      const buttons = screen.getAllByRole('button');
      const addPetButton = buttons.find(btn =>
        btn.textContent?.includes('Agregar Mascota') || btn.textContent?.includes('Agregar')
      );
      fireEvent.click(addPetButton!);

      // Fill pet info (name, breed, date)
      const textInputs = document.querySelectorAll('input[type="text"]');
      const petNameInput = textInputs[1]; // Second text input is pet name
      const breedInput = textInputs[2]; // Third is breed

      fireEvent.change(petNameInput, { target: { value: 'Max' } });
      fireEvent.change(breedInput, { target: { value: 'Labrador' } });

      const dateInput = document.querySelectorAll('input[type="date"]')[0];
      fireEvent.change(dateInput, { target: { value: '2020-01-01' } });

      // Submit
      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        // First: Create customer
        expect(mockFetch).toHaveBeenCalledWith('/api/customers', expect.any(Object));
      });

      await waitFor(() => {
        // Then: Create pet
        expect(mockFetch).toHaveBeenCalledWith('/api/pets', expect.any(Object));
      });
    });

    it('should include tenantId in submission', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'customer-123' }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan' } });

      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith('/api/customers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('"tenantId":"tenant-123"'),
        });
      });
    });

    it('should show loading state during submission', async () => {
      mockFetch.mockImplementation(() => new Promise(() => {})); // Never resolves

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan' } });

      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Guardando...' })).toBeDisabled();
      });
    });
  });

  describe('Success Modal', () => {
    it('should show success modal after successful submission', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'customer-123' }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan Pérez' } });

      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        expect(screen.getByText('¡Cliente creado exitosamente!')).toBeInTheDocument();
      });
    });

    it('should display customer name in modal', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'customer-123' }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan Pérez' } });

      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        expect(screen.getByText(/Juan Pérez/)).toBeInTheDocument();
      });
    });

    it('should display pet info in modal when pets created', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: 'customer-123' }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ pet: { id: 'pet-123', name: 'Max' } }),
        } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      // Fill customer name
      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan' } });

      // Add a pet with required fields
      const buttons = screen.getAllByRole('button');
      const addPetButton = buttons.find(btn =>
        btn.textContent?.includes('Agregar Mascota') || btn.textContent?.includes('Agregar')
      );
      fireEvent.click(addPetButton!);

      const textInputs = document.querySelectorAll('input[type="text"]');
      fireEvent.change(textInputs[1], { target: { value: 'Max' } }); // Pet name
      fireEvent.change(textInputs[2], { target: { value: 'Labrador' } }); // Breed

      const dateInput = document.querySelectorAll('input[type="date"]')[0];
      fireEvent.change(dateInput, { target: { value: '2020-01-01' } });

      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        expect(screen.getByText(/Se agregó la mascota: Max/)).toBeInTheDocument();
      });
    });

    it('does not offer to retry pets when the customer was saved without any (#304)', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'customer-123' }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan' } });
      fireEvent.submit(document.querySelector('form') as HTMLFormElement);

      await waitFor(() => {
        expect(screen.getByText('¡Cliente creado exitosamente!')).toBeInTheDocument();
      });

      const submit = screen.getByTestId('submit-customer-button');
      expect(submit).not.toHaveTextContent('Reintentar mascotas');
      // Nothing is left to save: a second click must not post again
      expect(submit).toBeDisabled();
    });

    it('should navigate to appointments with the pet when one was created', async () => {
      mockFetch
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'customer-123' }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ pet: { id: 'pet-9', name: 'Max' } }),
        } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      fireEvent.change(document.querySelectorAll('input[type="text"]')[0], { target: { value: 'Juan' } });
      const addPetButton = screen.getAllByRole('button').find((b) => b.textContent?.includes('Agregar Mascota'));
      fireEvent.click(addPetButton!);
      const textInputs = document.querySelectorAll('input[type="text"]');
      fireEvent.change(textInputs[1], { target: { value: 'Max' } });
      fireEvent.change(textInputs[2], { target: { value: 'Labrador' } });
      fireEvent.change(document.querySelectorAll('input[type="date"]')[0], { target: { value: '2020-01-01' } });
      fireEvent.submit(document.querySelector('form') as HTMLFormElement);

      fireEvent.click(await screen.findByRole('button', { name: 'Crear Cita para Max' }));

      expect(mockPush).toHaveBeenCalledWith('/dashboard/appointments/new?customerId=customer-123&petId=pet-9');
    });

    it('offers to register a pet instead of an appointment when the customer has none (#302)', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'customer-123' }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      fireEvent.change(document.querySelectorAll('input[type="text"]')[0], { target: { value: 'Juan' } });
      fireEvent.submit(document.querySelector('form') as HTMLFormElement);

      await waitFor(() => {
        expect(screen.getByText('¡Cliente creado exitosamente!')).toBeInTheDocument();
      });

      // An appointment needs a pet: the shortcut would lead to a form that cannot be submitted
      expect(screen.queryByRole('button', { name: /Crear Cita/ })).not.toBeInTheDocument();
      expect(screen.getByText(/Para agendar una cita primero registra una mascota/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Registrar una mascota' }));

      expect(mockPush).toHaveBeenCalledWith('/dashboard/pets/new?customerId=customer-123');
    });

    it('should navigate to customers when view list button clicked', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'customer-123' }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan' } });

      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        expect(screen.getByText('¡Cliente creado exitosamente!')).toBeInTheDocument();
      });

      // Click view customers button
      const viewButton = screen.getByRole('button', { name: /Ver Lista de Clientes/ });
      fireEvent.click(viewButton);

      expect(mockPush).toHaveBeenCalledWith('/dashboard/customers');
    });
  });

  describe('Error Handling', () => {
    it('should show toast error on customer creation failure', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ message: 'Email already exists' }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan' } });

      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockedToast.error).toHaveBeenCalledWith('Email already exists');
      });
    });

    it('should show default error message when no message provided', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: async () => ({}),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan' } });

      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockedToast.error).toHaveBeenCalledWith('Error al crear cliente');
      });
    });

    describe('when a pet fails after the customer was created', () => {
      const customerOk = { ok: true, json: async () => ({ id: 'customer-123' }) } as Response;
      const petFails = {
        ok: false,
        json: async () => ({
          message: 'La unidad de peso debe ser kg o lbs',
          errors: [{ field: 'weightUnit', message: 'La unidad de peso debe ser kg o lbs' }],
        }),
      } as Response;
      const petOk = (id: string, name: string) =>
        ({ ok: true, json: async () => ({ pet: { id, name } }) }) as Response;

      const fillCustomerWithPets = (names: string[]) => {
        fireEvent.change(document.querySelectorAll('input[type="text"]')[0], { target: { value: 'Juan' } });
        names.forEach(() => fireEvent.click(screen.getByTestId('add-pet-button')));
        names.forEach((name, i) => {
          // Each pet card has name, breed and microchip text inputs, after the
          // customer's name and address inputs
          const textInputs = document.querySelectorAll('input[type="text"]');
          fireEvent.change(textInputs[2 + i * 3], { target: { value: name } });
          fireEvent.change(textInputs[3 + i * 3], { target: { value: 'Mestizo' } });
          fireEvent.change(document.querySelectorAll('input[type="date"]')[i], { target: { value: '2020-01-01' } });
        });
      };

      it('does not claim success and says which pet failed and why', async () => {
        mockFetch.mockResolvedValueOnce(customerOk).mockResolvedValueOnce(petFails);

        render(<NewCustomerForm {...defaultProps} />);
        fillCustomerWithPets(['Max']);
        fireEvent.submit(document.querySelector('form') as HTMLFormElement);

        const panel = await screen.findByTestId('pets-failed-panel');
        expect(panel).toHaveTextContent('Max');
        expect(panel).toHaveTextContent('La unidad de peso debe ser kg o lbs');
        expect(screen.queryByText('¡Cliente creado exitosamente!')).not.toBeInTheDocument();
      });

      it('keeps the failed pet in the form and retries without recreating the customer', async () => {
        mockFetch
          .mockResolvedValueOnce(customerOk)
          .mockResolvedValueOnce(petFails)
          .mockResolvedValueOnce(petOk('pet-1', 'Max'));

        render(<NewCustomerForm {...defaultProps} />);
        fillCustomerWithPets(['Max']);
        fireEvent.submit(document.querySelector('form') as HTMLFormElement);
        await screen.findByTestId('pets-failed-panel');

        // The pet's data is still there to fix
        expect(screen.getByDisplayValue('Max')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Reintentar mascotas' }));

        await waitFor(() => {
          expect(screen.getByText('¡Cliente creado exitosamente!')).toBeInTheDocument();
        });
        const customerPosts = mockFetch.mock.calls.filter(([url]) => url === '/api/customers');
        expect(customerPosts).toHaveLength(1);
        const petPosts = mockFetch.mock.calls.filter(([url]) => url === '/api/pets');
        expect(petPosts).toHaveLength(2);
        expect(JSON.parse(String(petPosts[1][1]?.body)).customerId).toBe('customer-123');
      });

      it('only retries the pets that failed', async () => {
        mockFetch
          .mockResolvedValueOnce(customerOk)
          .mockResolvedValueOnce(petOk('pet-1', 'Max'))
          .mockResolvedValueOnce(petFails)
          .mockResolvedValueOnce(petOk('pet-2', 'Luna'));

        render(<NewCustomerForm {...defaultProps} />);
        fillCustomerWithPets(['Max', 'Luna']);
        fireEvent.submit(document.querySelector('form') as HTMLFormElement);

        const panel = await screen.findByTestId('pets-failed-panel');
        expect(panel).toHaveTextContent('Luna');
        expect(panel).not.toHaveTextContent('La unidad de peso debe ser kg o lbs: Max');
        expect(screen.queryByDisplayValue('Max')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Reintentar mascotas' }));

        await waitFor(() => {
          expect(screen.getByText(/Se agregaron 2 mascotas: Max, Luna/)).toBeInTheDocument();
        });
        const petPosts = mockFetch.mock.calls.filter(([url]) => url === '/api/pets');
        expect(petPosts).toHaveLength(3);
        expect(JSON.parse(String(petPosts[2][1]?.body)).name).toBe('Luna');
      });

      it('offers to add the pet from the pet form for this customer', async () => {
        mockFetch.mockResolvedValueOnce(customerOk).mockResolvedValueOnce(petFails);

        render(<NewCustomerForm {...defaultProps} />);
        fillCustomerWithPets(['Max']);
        fireEvent.submit(document.querySelector('form') as HTMLFormElement);
        await screen.findByTestId('pets-failed-panel');

        expect(screen.getByRole('link', { name: /Agregar mascota/ })).toHaveAttribute(
          'href',
          '/dashboard/pets/new?customerId=customer-123'
        );
      });
    });
  });

  describe('Cancel Navigation', () => {
    it('should navigate back when cancel clicked', () => {
      render(<NewCustomerForm {...defaultProps} />);

      fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

      expect(mockBack).toHaveBeenCalled();
    });
  });

  describe('Double Submit Prevention', () => {
    it('should prevent multiple submissions on rapid clicks', async () => {
      // Create a delayed mock that we can control
      let resolveFirst: (value: Response) => void;
      const firstCallPromise = new Promise<Response>((resolve) => {
        resolveFirst = resolve;
      });

      mockFetch.mockReturnValueOnce(firstCallPromise);

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan Pérez' } });

      const form = document.querySelector('form') as HTMLFormElement;

      // Submit the form multiple times rapidly (simulating double-click)
      fireEvent.submit(form);
      fireEvent.submit(form);
      fireEvent.submit(form);

      // Should only have called fetch once despite multiple submits
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Resolve the promise to clean up
      resolveFirst!({
        ok: true,
        json: async () => ({ id: 'customer-123' }),
      } as Response);

      await waitFor(() => {
        expect(screen.getByText('¡Cliente creado exitosamente!')).toBeInTheDocument();
      });
    });

    it('should allow new submission after previous submission completes with error', async () => {
      // First submission fails
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ message: 'Server error' }),
      } as Response);

      // Second submission succeeds
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'customer-123' }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan Pérez' } });

      const form = document.querySelector('form') as HTMLFormElement;

      // First submission
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockedToast.error).toHaveBeenCalledWith('Server error');
      });

      // Second submission should be allowed after error
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledTimes(2);
      });
    });

    it('should disable submit button while submitting', async () => {
      // Never-resolving promise to keep loading state
      mockFetch.mockImplementation(() => new Promise(() => {}));

      render(<NewCustomerForm {...defaultProps} />);

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan Pérez' } });

      const submitButton = screen.getByRole('button', { name: 'Crear Cliente' });
      expect(submitButton).not.toBeDisabled();

      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        const loadingButton = screen.getByRole('button', { name: 'Guardando...' });
        expect(loadingButton).toBeDisabled();
      });
    });
  });

  describe('Location Selection', () => {
    it('should include locationId in submission', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'customer-123' }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);

      // Select location
      fireEvent.change(screen.getByTestId('location-select'), {
        target: { value: 'location-1' },
      });

      const nameInput = document.querySelectorAll('input[type="text"]')[0];
      fireEvent.change(nameInput, { target: { value: 'Juan' } });

      const form = document.querySelector('form') as HTMLFormElement;
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith('/api/customers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('"locationId":"location-1"'),
        });
      });
    });
  });

  describe('Contact Method Options', () => {
    it('should render all contact method options', () => {
      render(<NewCustomerForm {...defaultProps} />);

      // Find the contact method dropdown (first combobox)
      const contactMethodSelect = screen.getAllByRole('combobox')[0];

      // Check options exist in the select
      expect(contactMethodSelect.querySelector('option[value="phone"]')).toBeTruthy();
      expect(contactMethodSelect.querySelector('option[value="email"]')).toBeTruthy();
      expect(contactMethodSelect.querySelector('option[value="whatsapp"]')).toBeTruthy();
    });

    it('should default to phone contact method', () => {
      render(<NewCustomerForm {...defaultProps} />);

      const contactMethodSelect = screen.getAllByRole('combobox')[0];
      expect(contactMethodSelect).toHaveValue('phone');
    });
  });

  describe('Pet field validation', () => {
    const addPetWithBasics = () => {
      fireEvent.change(document.querySelectorAll('input[type="text"]')[0], { target: { value: 'Juan' } });
      fireEvent.click(screen.getByTestId('add-pet-button'));
      const textInputs = document.querySelectorAll('input[type="text"]');
      fireEvent.change(textInputs[1], { target: { value: 'Max' } });
      fireEvent.change(textInputs[2], { target: { value: 'Labrador' } });
      fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: '2020-01-01' } });
    };

    it('offers only the weight units the server accepts', () => {
      render(<NewCustomerForm {...defaultProps} />);
      fireEvent.click(screen.getByTestId('add-pet-button'));

      const unitSelect = screen.getByTestId('pet-weight-unit-0') as HTMLSelectElement;
      expect(Array.from(unitSelect.options).map((o) => o.value)).toEqual(['kg', 'lbs']);
    });

    it('lets the weight take two decimals and caps the birth date at today', () => {
      render(<NewCustomerForm {...defaultProps} />);
      fireEvent.click(screen.getByTestId('add-pet-button'));

      const weightInput = document.querySelector('input[type="number"]') as HTMLInputElement;
      expect(weightInput.step).toBe('0.01');
      expect(weightInput.min).toBe('0.01');
      const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
      expect(dateInput.max).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('blocks a zero weight with a Spanish message before creating anything', async () => {
      render(<NewCustomerForm {...defaultProps} />);
      addPetWithBasics();
      fireEvent.change(document.querySelector('input[type="number"]')!, { target: { value: '0' } });

      fireEvent.submit(document.querySelector('form') as HTMLFormElement);

      expect(await screen.findByText('El peso debe ser mayor a 0')).toBeInTheDocument();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('blocks a future birth date with a Spanish message before creating anything', async () => {
      render(<NewCustomerForm {...defaultProps} />);
      addPetWithBasics();
      fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: '2999-01-01' } });

      fireEvent.submit(document.querySelector('form') as HTMLFormElement);

      expect(await screen.findByText('La fecha de nacimiento no puede ser una fecha futura')).toBeInTheDocument();
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('Server validation errors', () => {
    it('shows the Spanish per-field messages next to the customer fields', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: async () => ({
          message: 'El email no es válido',
          errors: [{ field: 'email', message: 'El email no es válido' }],
        }),
      } as Response);

      render(<NewCustomerForm {...defaultProps} />);
      fireEvent.change(document.querySelectorAll('input[type="text"]')[0], { target: { value: 'Juan' } });
      fireEvent.submit(document.querySelector('form') as HTMLFormElement);

      expect(await screen.findByTestId('customer-error-email')).toHaveTextContent('El email no es válido');
      expect(mockedToast.error).toHaveBeenCalledWith('El email no es válido');
    });
  });
});
