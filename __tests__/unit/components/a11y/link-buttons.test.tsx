/**
 * @jest-environment jsdom
 *
 * Refs #309: navigation was written as <Link><Button/></Link>, which nests a
 * button inside a link (invalid, two tab stops, announced twice). They are
 * now links styled as buttons.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { render, screen, within } from '@testing-library/react';
import { prismaMock } from '../../../mocks/prisma';
import { MedicalHistoryDetail } from '@/components/medical/MedicalHistoryDetail';
import { MedicalHistoryMain } from '@/components/medical/MedicalHistoryMain';
import { CustomersList } from '@/components/customers/CustomersList';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}));

jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const history = {
  id: 'history-1',
  tenantId: 'tenant-1',
  visitDate: new Date('2026-11-13T18:30:00Z'),
  reasonForVisit: 'Control rutinario',
  diagnosis: 'Sano',
  treatment: null,
  notes: null,
  staff: { id: 'staff-1', name: 'Dra. Ruiz' },
  pet: {
    id: 'pet-1',
    name: 'Firulais',
    species: 'dog',
    breed: 'Mestizo',
    weight: 12.5,
    weightUnit: 'kg',
    customer: { id: 'customer-1', name: 'Ana López', phone: '5512345678', email: null },
  },
  medicalOrder: null,
};

const nestedButtons = () => document.querySelectorAll('a button, button a');

describe('links styled as buttons (#309)', () => {
  it('consultation detail: every action is a single link', async () => {
    prismaMock.tenant.findUnique.mockResolvedValue({ countryCode: 'MX', tenantSettings: null } as any);
    prismaMock.medicalHistory.findUniqueOrThrow.mockResolvedValue(history as any);

    render(await MedicalHistoryDetail({ tenantId: 'tenant-1', historyId: 'history-1' }));

    expect(nestedButtons()).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'Ver Perfil de Mascota' })).toHaveAttribute('href', '/dashboard/pets/pet-1');
    expect(screen.getByRole('link', { name: 'Ver Cliente' })).toHaveAttribute(
      'href',
      '/dashboard/customers/customer-1'
    );
    expect(screen.getByRole('link', { name: 'Agendar seguimiento' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Nueva Consulta' })).toHaveAttribute(
      'href',
      '/dashboard/pets/pet-1/consultation/new'
    );
    expect(screen.getByRole('link', { name: 'Volver a Historia Clínica' })).toHaveAttribute(
      'href',
      '/dashboard/medical-history'
    );
  });

  it('consultation list: every action is a single link', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ histories: [history], total: 1 }),
    })) as unknown as typeof fetch;

    render(<MedicalHistoryMain tenantId="tenant-1" />);

    const details = await screen.findAllByRole('link', { name: 'Ver Detalle' });
    expect(details[0]).toHaveAttribute('href', '/dashboard/medical-history/history-1');
    expect(screen.getByRole('link', { name: 'Nueva Consulta' })).toHaveAttribute(
      'href',
      '/dashboard/medical-history/new'
    );
    expect(nestedButtons()).toHaveLength(0);
  });

  it('customer list: view and edit are named links, archive is a named button', () => {
    render(
      <CustomersList
        customers={[
          {
            id: 'c-1',
            name: 'Ana López',
            isActive: true,
            createdAt: '2026-01-01T00:00:00.000Z',
            _count: { pets: 1, appointments: 1 },
          },
        ]}
        searchTerm=""
        onSearchChange={() => {}}
      />
    );

    expect(nestedButtons()).toHaveLength(0);
    const table = within(screen.getByTestId('customers-table'));
    expect(table.getByRole('link', { name: 'Ver cliente' })).toHaveAttribute('href', '/dashboard/customers/c-1');
    expect(table.getByRole('link', { name: 'Editar cliente' })).toHaveAttribute(
      'href',
      '/dashboard/customers/c-1?edit=true'
    );
    expect(table.getByRole('button', { name: 'Archivar cliente' })).toBeInTheDocument();
    // Mobile cards render the same customer again
    expect(screen.getAllByRole('link', { name: 'Ver cliente' })).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'Editar cliente' })).toHaveLength(2);
  });
});
