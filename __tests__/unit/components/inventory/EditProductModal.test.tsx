/**
 * Issue #321: "Unidad de Medida" is captured when a product is created but the
 * edit form had no field for it, so it could not be seen or corrected.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EditProductModal } from '@/components/inventory/EditProductModal';
import type { InventoryItemWithStock } from '@/types';

jest.mock('@/lib/inventory', () => ({
  getInventoryCategories: () => [{ value: 'MEDICINE', label: 'Medicamento' }],
}));

global.fetch = jest.fn();
const mockFetch = global.fetch as jest.MockedFunction<typeof fetch>;

const item = {
  id: 'item-1',
  name: 'Amoxicilina',
  category: 'MEDICINE',
  description: null,
  activeCompound: null,
  presentation: 'Tableta',
  measure: 'mg',
  brand: null,
  quantity: 10,
  minStock: 2,
  storageLocation: null,
  locationId: null,
  expirationDate: null,
  cost: 5,
  price: 9,
  batchNumber: null,
  specialNotes: null,
} as unknown as InventoryItemWithStock;

function renderModal(onSuccess = jest.fn()) {
  const utils = render(
    <EditProductModal
      isOpen
      onClose={jest.fn()}
      onSuccess={onSuccess}
      item={item}
      tenantId="tenant-1"
    />
  );
  const measureInput = () =>
    utils.container.querySelector<HTMLInputElement>('input[name="measure"]');
  return { ...utils, measureInput, onSuccess };
}

describe('EditProductModal "Unidad de Medida" (#321)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [] }),
    } as Response);
  });

  it('shows the unit of measure of the product', async () => {
    const { measureInput } = renderModal();

    expect(screen.getByText('Unidad de Medida')).toBeInTheDocument();
    await waitFor(() => {
      expect(measureInput()).toHaveValue('mg');
    });
  });

  it('saves the unit of measure the user typed', async () => {
    const { measureInput, onSuccess } = renderModal();

    await waitFor(() => {
      expect(measureInput()).toHaveValue('mg');
    });
    fireEvent.change(measureInput()!, { target: { value: 'ml' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar|actualizar/i }));

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalled();
    });
    const putCall = mockFetch.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(putCall?.[0]).toBe('/api/inventory/item-1');
    expect(JSON.parse(String(putCall?.[1]?.body)).measure).toBe('ml');
  });
});
