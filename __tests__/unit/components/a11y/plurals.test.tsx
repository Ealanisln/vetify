/**
 * @jest-environment jsdom
 *
 * Refs #306: counters printed "1 mascotas" and "1 citas".
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { CustomersList } from '@/components/customers/CustomersList';
import { DuplicateCustomersManager } from '@/components/customers/DuplicateCustomersManager';
import { PetsList } from '@/components/pets/PetsList';
import type { PetWithOwner } from '@/types';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}));

jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const customer = (pets: number, appointments: number) => ({
  id: `c-${pets}-${appointments}`,
  name: 'Ana López',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  _count: { pets, appointments },
});

const renderCustomers = (pets: number, appointments: number) =>
  render(<CustomersList customers={[customer(pets, appointments)]} searchTerm="" onSearchChange={() => {}} />);

const makePet = (appointments: number, medicalHistories: number) =>
  ({
    id: 'pet-1',
    name: 'Firulais',
    species: 'dog',
    breed: 'Labrador',
    gender: 'male',
    customer: { id: 'c-1', name: 'Ana', email: 'ana@example.com' },
    appointments: Array.from({ length: appointments }, (_, i) => ({ id: `a-${i}` })),
    medicalHistories: Array.from({ length: medicalHistories }, (_, i) => ({ id: `h-${i}` })),
  }) as unknown as PetWithOwner;

describe('plurals (#306)', () => {
  describe('CustomersList', () => {
    it('uses the singular for one pet and one appointment', () => {
      renderCustomers(1, 1);

      expect(screen.getAllByText('1 mascota')).toHaveLength(2); // table + mobile card
      expect(screen.getByText('1 cita')).toBeInTheDocument();
      expect(screen.queryByText('1 mascotas')).not.toBeInTheDocument();
      expect(screen.queryByText('1 citas')).not.toBeInTheDocument();
    });

    it('keeps the plural for zero and for several', () => {
      renderCustomers(0, 3);

      expect(screen.getAllByText('0 mascotas')).toHaveLength(2);
      expect(screen.getByText('3 citas')).toBeInTheDocument();
    });
  });

  describe('PetsList', () => {
    it('uses the singular for one appointment and one consultation', () => {
      render(<PetsList pets={[makePet(1, 1)]} maxPets={100} searchQuery="" onSearchChange={() => {}} />);

      expect(screen.getByLabelText('1 cita')).toHaveTextContent(/^1 cita$/);
      expect(screen.getByLabelText('1 consulta')).toHaveTextContent(/^1 consulta$/);
    });

    it('keeps the plural for zero and for several', () => {
      render(<PetsList pets={[makePet(0, 2)]} maxPets={100} searchQuery="" onSearchChange={() => {}} />);

      expect(screen.getByLabelText('0 citas')).toHaveTextContent(/^0 citas$/);
      expect(screen.getByLabelText('2 consultas')).toHaveTextContent(/^2 consultas$/);
    });

    it('says "1 mascota registrada" on an unlimited plan with a single pet', () => {
      render(
        <PetsList pets={[makePet(0, 0)]} maxPets={-1} totalPets={1} searchQuery="" onSearchChange={() => {}} />
      );

      expect(screen.getByTestId('pets-limit-indicator')).toHaveTextContent(/^1 mascota registrada$/);
    });

    it('keeps "1 de 50 mascotas registradas" when the plan has a limit', () => {
      render(
        <PetsList pets={[makePet(0, 0)]} maxPets={50} totalPets={1} searchQuery="" onSearchChange={() => {}} />
      );

      expect(screen.getByTestId('pets-limit-indicator')).toHaveTextContent(/^1 de 50 mascotas registradas$/);
    });
  });

  describe('DuplicateCustomersManager', () => {
    const similar = (id: string, appointments: number) => ({
      id,
      name: `Cliente ${id}`,
      phone: null,
      email: null,
      pets: [],
      appointments: Array.from({ length: appointments }, (_, i) => ({
        id: `${id}-a-${i}`,
        dateTime: '2026-01-01T10:00:00.000Z',
        status: 'COMPLETED',
      })),
    });

    it('uses the singular for one previous appointment', async () => {
      global.fetch = jest.fn(async () => ({
        ok: true,
        json: async () => ({
          customers: [
            {
              id: 'dup-1',
              name: 'Ana López',
              phone: null,
              email: null,
              address: null,
              source: 'PUBLIC_BOOKING',
              createdAt: '2026-01-01T00:00:00.000Z',
              pets: [],
              similarCustomers: [similar('s1', 1), similar('s2', 2)],
              latestRequest: null,
              totalSimilar: 2,
            },
          ],
          stats: { totalNeedingReview: 1, totalSimilarCustomers: 2, avgSimilarityScore: 2 },
        }),
      })) as unknown as typeof fetch;

      render(<DuplicateCustomersManager />);

      fireEvent.click(await screen.findByRole('button', { name: /Ver detalles/ }));

      expect(screen.getByText(/1 cita anterior$/)).toBeInTheDocument();
      expect(screen.getByText(/2 citas anteriores$/)).toBeInTheDocument();
      expect(screen.queryByText(/1 citas/)).not.toBeInTheDocument();
    });
  });
});
