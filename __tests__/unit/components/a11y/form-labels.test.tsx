/**
 * @jest-environment jsdom
 *
 * Refs #309: the visible label of each field was a sibling of the control
 * without htmlFor/id, so the field had no accessible name.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NewCustomerForm } from '@/components/customers/NewCustomerForm';
import { AddPetForm } from '@/components/pets/AddPetForm';
import { NewMedicalHistoryForm } from '@/components/medical/NewMedicalHistoryForm';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), refresh: jest.fn() }),
}));

jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const locations = [
  { id: 'loc-1', name: 'Matriz', isPrimary: true },
  { id: 'loc-2', name: 'Sucursal Norte', isPrimary: false },
];
const customers = [{ id: 'customer-1', name: 'Juan Pérez', phone: '5512345678', email: 'juan@test.com' }];
const pet = {
  id: 'pet-1',
  name: 'Firulais',
  species: 'dog',
  customer: { id: 'customer-1', name: 'Ana López', phone: '5512345678' },
};

const json = (body: unknown) => ({ ok: true, json: async () => body }) as Response;

beforeEach(() => {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/locations')) return json({ data: locations });
    if (url.startsWith('/api/customers')) return json(customers);
    if (url.startsWith('/api/pets')) return json({ success: true, data: [pet] });
    return json({ items: [] });
  }) as unknown as typeof fetch;
});

describe('NewCustomerForm labels (#309)', () => {
  it('names every customer field after its visible label', async () => {
    render(<NewCustomerForm tenantId="tenant-1" />);

    expect(screen.getByLabelText('Nombre Completo *')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
    expect(screen.getByLabelText('Teléfono')).toHaveAttribute('type', 'tel');
    expect(screen.getByLabelText('Método de Contacto Preferido').tagName).toBe('SELECT');
    expect(screen.getByLabelText('Dirección')).toBeInTheDocument();
    expect(screen.getByLabelText('Notas').tagName).toBe('TEXTAREA');
    expect((await screen.findByLabelText('Ubicación')).tagName).toBe('SELECT');
  });

  it('names every field of each added pet, without sharing ids between pets', async () => {
    render(<NewCustomerForm tenantId="tenant-1" />);
    await screen.findByLabelText('Ubicación');
    fireEvent.click(screen.getByTestId('add-pet-button'));
    fireEvent.click(screen.getByTestId('add-pet-button'));

    for (const label of [
      'Nombre *',
      'Especie *',
      'Raza *',
      'Fecha de Nacimiento *',
      'Género *',
      'Peso',
      'Microchip',
      'Esterilizado/Castrado',
    ]) {
      expect(screen.getAllByLabelText(label)).toHaveLength(2);
    }
    expect(screen.getAllByRole('combobox', { name: 'Unidad de peso' })).toHaveLength(2);
    expect(screen.getAllByRole('checkbox', { name: 'Esterilizado/Castrado' })).toHaveLength(2);

    const ids = Array.from(document.querySelectorAll('[id]')).map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives the icon-only remove pet button a name', async () => {
    render(<NewCustomerForm tenantId="tenant-1" />);
    await screen.findByLabelText('Ubicación');
    fireEvent.click(screen.getByTestId('add-pet-button'));

    expect(screen.getByRole('button', { name: 'Quitar mascota #1' })).toBeInTheDocument();
  });
});

describe('AddPetForm labels (#309)', () => {
  it('names the owner selector and every pet field', async () => {
    render(<AddPetForm />);

    expect((await screen.findByLabelText('Cliente *')).tagName).toBe('SELECT');
    expect(screen.getByLabelText('Nombre *')).toHaveAttribute('name', 'name');
    expect(screen.getByLabelText('Especie *')).toHaveAttribute('name', 'species');
    expect(screen.getByLabelText('Raza')).toHaveAttribute('name', 'breed');
    expect(screen.getByLabelText('Género *')).toHaveAttribute('name', 'gender');
    expect(screen.getByLabelText('Fecha de nacimiento *')).toHaveAttribute('name', 'dateOfBirth');
    expect(screen.getByLabelText('Peso')).toHaveAttribute('name', 'weight');
    expect(screen.getByRole('combobox', { name: 'Unidad de peso' })).toHaveAttribute('name', 'weightUnit');
    expect(screen.getByLabelText('Número de microchip')).toHaveAttribute('name', 'microchipNumber');
    expect(screen.getByRole('checkbox', { name: 'Está esterilizado/castrado' })).toBeInTheDocument();
    expect((await screen.findByLabelText('Ubicación')).tagName).toBe('SELECT');
  });

  it('names the fields of the inline new customer form', async () => {
    render(<AddPetForm />);
    await screen.findByLabelText('Cliente *');
    fireEvent.click(screen.getByRole('button', { name: /Crear Nuevo Cliente/ }));

    expect(screen.getByLabelText('Nombre Completo *')).toHaveAttribute('name', 'name');
    expect(screen.getByLabelText('Teléfono')).toHaveAttribute('name', 'phone');
    expect(screen.getByLabelText('Email')).toHaveAttribute('name', 'email');
    expect(screen.getByLabelText('Método de Contacto Preferido')).toHaveAttribute('name', 'preferredContactMethod');
    expect(screen.getByLabelText('Dirección')).toHaveAttribute('name', 'address');
    expect(screen.getByRole('button', { name: /Crear Nuevo Cliente/ })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('NewMedicalHistoryForm labels (#309)', () => {
  it('names the pet search, the consultation fields and each prescription field', async () => {
    render(<NewMedicalHistoryForm tenantId="tenant-1" attendingStaffName="Ana Ruiz" />);

    const search = screen.getByRole('textbox', { name: 'Buscar mascota por nombre o cliente' });
    fireEvent.change(search, { target: { value: 'Firu' } });
    fireEvent.click(await screen.findByRole('button', { name: /Firulais/ }));

    expect(screen.getByLabelText('Motivo de Consulta *')).toBeRequired();
    expect(screen.getByLabelText('Diagnóstico')).toBeInTheDocument();
    expect(screen.getByLabelText('Tratamiento').tagName).toBe('TEXTAREA');
    expect(screen.getByLabelText('Notas Adicionales').tagName).toBe('TEXTAREA');

    fireEvent.click(screen.getByRole('button', { name: /Agregar Medicamento/ }));
    await waitFor(() => expect(screen.getByLabelText('Nombre del Medicamento')).toBeInTheDocument());
    for (const label of ['Cantidad', 'Dosis', 'Frecuencia', 'Duración', 'Instrucciones']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Quitar medicamento 1' })).toBeInTheDocument();
  });
});
