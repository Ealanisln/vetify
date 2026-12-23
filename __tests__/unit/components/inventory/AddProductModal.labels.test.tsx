/**
 * @jest-environment jsdom
 *
 * Browser pass of 22/Dec/2026: none of the visible labels of "Agregar
 * Producto" was tied to its field (label without htmlFor, input without id),
 * so clicking a label did nothing and screen readers announced bare fields.
 */
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AddProductModal } from '@/components/inventory/AddProductModal';

let locations: Array<{ id: string; name: string }>;

beforeEach(() => {
  locations = [{ id: 'loc-1', name: 'Matriz' }];
  global.fetch = jest.fn(() =>
    Promise.resolve({ ok: true, json: () => Promise.resolve({ data: locations }) })
  ) as unknown as typeof fetch;
});

async function renderModal() {
  render(<AddProductModal isOpen onClose={jest.fn()} onSuccess={jest.fn()} tenantId="tenant-1" />);
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/locations'));
}

const fields: Array<[label: string, name: string, tag: string]> = [
  ['Nombre del Producto *', 'name', 'INPUT'],
  ['Categoría *', 'category', 'SELECT'],
  ['Marca', 'brand', 'INPUT'],
  ['Presentación', 'presentation', 'INPUT'],
  ['Unidad de Medida', 'measure', 'INPUT'],
  ['Principio Activo', 'activeCompound', 'INPUT'],
  ['Cantidad Inicial', 'quantity', 'INPUT'],
  ['Stock Mínimo', 'minStock', 'INPUT'],
  ['Costo', 'cost', 'INPUT'],
  ['Precio de Venta', 'price', 'INPUT'],
  ['Ubicación', 'storageLocation', 'INPUT'],
  ['Fecha de Vencimiento', 'expirationDate', 'INPUT'],
  ['Número de Lote', 'batchNumber', 'INPUT'],
  ['Descripción', 'description', 'TEXTAREA'],
  ['Notas Especiales', 'specialNotes', 'TEXTAREA'],
];

describe('AddProductModal labels', () => {
  it.each(fields)('ties "%s" to its field', async (label, name, tag) => {
    await renderModal();

    const field = screen.getByLabelText(label);
    expect(field.tagName).toBe(tag);
    expect(field).toHaveAttribute('name', name);
  });

  it('leaves no visible label without a field', async () => {
    await renderModal();

    const labels = Array.from(document.querySelectorAll('label'));
    expect(labels).toHaveLength(fields.length);
    labels.forEach((label) => {
      expect(label.htmlFor).not.toBe('');
      expect(document.getElementById(label.htmlFor)).not.toBeNull();
    });
  });

  it('ties "Sucursal *" to its field when the clinic has several locations', async () => {
    locations = [
      { id: 'loc-1', name: 'Matriz' },
      { id: 'loc-2', name: 'Norte' },
    ];
    await renderModal();

    const field = await screen.findByLabelText('Sucursal *');
    expect(field.tagName).toBe('SELECT');
    expect(field).toHaveAttribute('name', 'locationId');
  });
});
