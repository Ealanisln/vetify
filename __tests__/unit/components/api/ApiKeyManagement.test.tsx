/**
 * Unit tests for ApiKeyManagement component
 *
 * Tests the main list component:
 * - Loading state shows spinner
 * - Error state shows retry button
 * - Empty state shows "No hay claves de API"
 * - Renders list of API keys
 * - Search filter works
 * - Status filter works
 * - Create button opens modal
 * - Edit opens a modal, delete asks in a dialog, errors go to toasts
 *   (no native prompt/confirm/alert)
 */

import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { ApiKeyManagement } from '@/components/api/ApiKeyManagement';

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

// Mock fetch
global.fetch = jest.fn();

// Mock window methods
const mockPrompt = jest.fn();
const mockConfirm = jest.fn();
const mockAlert = jest.fn();

beforeAll(() => {
  window.prompt = mockPrompt;
  window.confirm = mockConfirm;
  window.alert = mockAlert;
});

describe('ApiKeyManagement', () => {
  const mockApiKeys = [
    {
      id: 'key-1',
      name: 'Production Key',
      keyPrefix: 'vfy_abc12345',
      scopes: ['read:pets', 'write:pets'],
      lastUsed: '2024-01-15T10:00:00.000Z',
      isActive: true,
      expiresAt: null,
      rateLimit: 1000,
      createdAt: '2024-01-01T00:00:00.000Z',
      locationId: null,
      location: null,
    },
    {
      id: 'key-2',
      name: 'Test Key',
      keyPrefix: 'vfy_def67890',
      scopes: ['read:appointments'],
      lastUsed: null,
      isActive: false,
      expiresAt: null,
      rateLimit: 500,
      createdAt: '2024-01-02T00:00:00.000Z',
      locationId: 'loc-1',
      location: {
        id: 'loc-1',
        name: 'Main Clinic',
      },
    },
  ];

  const mockLocations = [
    { id: 'loc-1', name: 'Main Clinic' },
    { id: 'loc-2', name: 'Downtown Branch' },
  ];

  // Real GET /api/locations body: createPaginatedResponse spread with success
  const mockLocationsResponse = {
    success: true,
    data: mockLocations,
    pagination: {
      page: 1,
      limit: 50,
      total: mockLocations.length,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  };

  const defaultProps = {
    tenantId: 'tenant-1',
  };

  beforeEach(() => {
    jest.clearAllMocks();

    // Default successful responses
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url === '/api/settings/api-keys') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              success: true,
              data: mockApiKeys,
            }),
        });
      }
      if (url.includes('/api/locations')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockLocationsResponse),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });
    });
  });

  describe('Loading State', () => {
    it('should show loading spinner while fetching', async () => {
      // Slow response
      (global.fetch as jest.Mock).mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  ok: true,
                  json: () =>
                    Promise.resolve({
                      success: true,
                      data: mockApiKeys,
                    }),
                }),
              1000
            )
          )
      );

      const { container } = render(<ApiKeyManagement {...defaultProps} />);

      // Look for the spinner by its CSS class
      const spinner = container.querySelector('.animate-spin');
      expect(spinner).toBeInTheDocument();
    });

    it('should hide loading spinner after data loads', async () => {
      const { container } = render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        const spinner = container.querySelector('.animate-spin');
        expect(spinner).not.toBeInTheDocument();
      });
    });
  });

  describe('Error State', () => {
    it('should show error message on fetch failure', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        json: () =>
          Promise.resolve({
            success: false,
            error: 'Error al cargar las claves de API',
          }),
      });

      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Error al cargar las claves de API')).toBeInTheDocument();
      });
    });

    it('should show retry button on error', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        json: () =>
          Promise.resolve({
            success: false,
            error: 'Error',
          }),
      });

      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Reintentar')).toBeInTheDocument();
      });
    });

    it('should retry fetch when clicking retry button', async () => {
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: false,
          json: () =>
            Promise.resolve({
              success: false,
              error: 'Error',
            }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              success: true,
              data: mockApiKeys,
            }),
        });

      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Reintentar')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Reintentar'));

      await waitFor(() => {
        expect(screen.getByText('Production Key')).toBeInTheDocument();
      });
    });
  });

  describe('Empty State', () => {
    it('should show empty state when no keys exist', async () => {
      (global.fetch as jest.Mock).mockImplementation((url: string) => {
        if (url === '/api/settings/api-keys') {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                data: [],
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([]),
        });
      });

      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('No hay claves de API')).toBeInTheDocument();
      });
    });

    it('should show "Crear Primera Clave" button in empty state', async () => {
      (global.fetch as jest.Mock).mockImplementation((url: string) => {
        if (url === '/api/settings/api-keys') {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                data: [],
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([]),
        });
      });

      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Crear Primera Clave')).toBeInTheDocument();
      });
    });
  });

  describe('API Keys List', () => {
    it('should render list of API keys', async () => {
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Production Key')).toBeInTheDocument();
        expect(screen.getByText('Test Key')).toBeInTheDocument();
      });
    });

    it('should show "Nueva Clave" button', async () => {
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Nueva Clave')).toBeInTheDocument();
      });
    });

    it('should show filters when keys exist', async () => {
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByPlaceholderText(/Buscar por nombre/)).toBeInTheDocument();
      });
    });
  });

  describe('Search Filter', () => {
    it('should filter keys by name', async () => {
      const user = userEvent.setup();
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Production Key')).toBeInTheDocument();
      });

      const searchInput = screen.getByPlaceholderText(/Buscar por nombre/);
      await user.type(searchInput, 'Production');

      expect(screen.getByText('Production Key')).toBeInTheDocument();
      expect(screen.queryByText('Test Key')).not.toBeInTheDocument();
    });

    it('should filter keys by prefix', async () => {
      const user = userEvent.setup();
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Production Key')).toBeInTheDocument();
      });

      const searchInput = screen.getByPlaceholderText(/Buscar por nombre/);
      await user.type(searchInput, 'vfy_abc');

      expect(screen.getByText('Production Key')).toBeInTheDocument();
      expect(screen.queryByText('Test Key')).not.toBeInTheDocument();
    });

    it('should show no results message when filter returns empty', async () => {
      const user = userEvent.setup();
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Production Key')).toBeInTheDocument();
      });

      const searchInput = screen.getByPlaceholderText(/Buscar por nombre/);
      await user.type(searchInput, 'nonexistent');

      expect(screen.getByText('Sin resultados')).toBeInTheDocument();
    });
  });

  describe('Status Filter', () => {
    it('should filter active keys only', async () => {
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Production Key')).toBeInTheDocument();
      });

      const statusSelect = screen.getByRole('combobox');
      fireEvent.change(statusSelect, { target: { value: 'active' } });

      expect(screen.getByText('Production Key')).toBeInTheDocument();
      expect(screen.queryByText('Test Key')).not.toBeInTheDocument();
    });

    it('should filter inactive keys only', async () => {
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Production Key')).toBeInTheDocument();
      });

      const statusSelect = screen.getByRole('combobox');
      fireEvent.change(statusSelect, { target: { value: 'inactive' } });

      expect(screen.queryByText('Production Key')).not.toBeInTheDocument();
      expect(screen.getByText('Test Key')).toBeInTheDocument();
    });

    it('should show all keys with "all" filter', async () => {
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Production Key')).toBeInTheDocument();
      });

      const statusSelect = screen.getByRole('combobox');
      fireEvent.change(statusSelect, { target: { value: 'all' } });

      expect(screen.getByText('Production Key')).toBeInTheDocument();
      expect(screen.getByText('Test Key')).toBeInTheDocument();
    });
  });

  describe('Create Key Flow', () => {
    it('should open create modal when clicking "Nueva Clave"', async () => {
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Nueva Clave')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Nueva Clave'));

      expect(screen.getByText('Nueva Clave de API')).toBeInTheDocument();
    });

    it('should list the tenant locations from the paginated /api/locations body', async () => {
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Nueva Clave')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Nueva Clave'));

      const select = await screen.findByLabelText('Ubicación (opcional)');
      const options = Array.from(select.querySelectorAll('option')).map((o) => o.textContent);
      expect(options).toEqual(['Todas las ubicaciones (Global)', 'Main Clinic', 'Downtown Branch']);
    });

    it('should hide the location selector when the locations body has no data array', async () => {
      (global.fetch as jest.Mock).mockImplementation((url: string) => {
        if (url === '/api/settings/api-keys') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ success: true, data: mockApiKeys }),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true }),
        });
      });

      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Nueva Clave')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Nueva Clave'));

      expect(screen.getByText('Nueva Clave de API')).toBeInTheDocument();
      expect(screen.queryByLabelText('Ubicación (opcional)')).not.toBeInTheDocument();
    });

    it('should show created key modal after successful creation', async () => {
      const user = userEvent.setup();

      // Mock successful creation
      (global.fetch as jest.Mock).mockImplementation((url: string, options?: RequestInit) => {
        if (url === '/api/settings/api-keys' && options?.method === 'POST') {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                data: {
                  id: 'key-new',
                  name: 'New Key',
                  keyPrefix: 'vfy_new12345',
                  fullKey: 'vfy_new12345_abcdef1234567890abcdef1234567890',
                  scopes: ['read:pets'],
                },
              }),
          });
        }
        if (url === '/api/settings/api-keys') {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                data: mockApiKeys,
              }),
          });
        }
        if (url.includes('/api/locations')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(mockLocationsResponse),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true }),
        });
      });

      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Nueva Clave')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Nueva Clave'));

      // Fill form
      const nameInput = screen.getByLabelText(/Nombre/i);
      await user.type(nameInput, 'New Key');

      // Submit
      await act(async () => {
        fireEvent.click(screen.getByText('Crear Clave'));
      });

      // Should show created modal
      await waitFor(() => {
        expect(screen.getByText('Clave de API Creada')).toBeInTheDocument();
      });
    });
  });

  /**
   * Keeps the default list/locations responses and answers `${method} ${url}`
   * with `handler`.
   */
  function mockKeyRequest(method: string, url: string, handler: () => Promise<unknown>) {
    const fallback = (global.fetch as jest.Mock).getMockImplementation();
    (global.fetch as jest.Mock).mockImplementation((reqUrl: string, options?: RequestInit) => {
      if (reqUrl === url && options?.method === method) return handler();
      return fallback?.(reqUrl, options);
    });
  }

  function jsonResponse(body: unknown, ok = true) {
    return Promise.resolve({ ok, json: () => Promise.resolve(body) });
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((res) => {
      resolve = res;
    });
    return { promise, resolve };
  }

  function callsWithMethod(method: string) {
    return (global.fetch as jest.Mock).mock.calls.filter(
      ([, opts]: [string, RequestInit]) => opts?.method === method
    );
  }

  async function renderLoaded() {
    render(<ApiKeyManagement {...defaultProps} />);
    await screen.findByText('Production Key');
  }

  describe('Edit Key', () => {
    it('should open an edit modal prefilled with the key name instead of prompt()', async () => {
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Editar')[0]);

      const dialog = screen.getByRole('dialog', { name: 'Editar Clave de API' });
      expect(within(dialog).getByLabelText(/Nombre/)).toHaveValue('Production Key');
      expect(mockPrompt).not.toHaveBeenCalled();
    });

    it('should rename the key with a PUT and confirm with a toast', async () => {
      mockKeyRequest('PUT', '/api/settings/api-keys/key-1', () =>
        jsonResponse({ success: true, data: { ...mockApiKeys[0], name: 'Updated Name' } })
      );
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Editar')[0]);
      const dialog = screen.getByRole('dialog', { name: 'Editar Clave de API' });
      const input = within(dialog).getByLabelText(/Nombre/);
      await userEvent.clear(input);
      await userEvent.type(input, '  Updated Name  ');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar Cambios' }));

      expect(await screen.findByText('Updated Name')).toBeInTheDocument();
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/settings/api-keys/key-1',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({ name: 'Updated Name' }),
        })
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(toast.success).toHaveBeenCalledWith('Clave actualizada');
    });

    it('should show the server error inside the modal and keep it open', async () => {
      mockKeyRequest('PUT', '/api/settings/api-keys/key-1', () =>
        jsonResponse({ success: false, error: 'El nombre es muy largo' }, false)
      );
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Editar')[0]);
      const dialog = screen.getByRole('dialog', { name: 'Editar Clave de API' });
      await userEvent.type(within(dialog).getByLabelText(/Nombre/), ' 2');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar Cambios' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent('El nombre es muy largo');
      expect(screen.getByRole('dialog', { name: 'Editar Clave de API' })).toBeInTheDocument();
      expect(mockAlert).not.toHaveBeenCalled();
    });

    it('should require a name before saving', async () => {
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Editar')[0]);
      const dialog = screen.getByRole('dialog', { name: 'Editar Clave de API' });
      const input = within(dialog).getByLabelText(/Nombre/);
      await userEvent.clear(input);
      await userEvent.type(input, '   ');
      fireEvent.submit(input.closest('form')!);

      expect(await within(dialog).findByRole('alert')).toHaveTextContent('El nombre es requerido');
      const putCalls = (global.fetch as jest.Mock).mock.calls.filter(
        ([, opts]: [string, RequestInit]) => opts?.method === 'PUT'
      );
      expect(putCalls).toHaveLength(0);
    });

    it('should send no request when the edit modal is saved without changing the name', async () => {
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Editar')[0]);
      const dialog = screen.getByRole('dialog', { name: 'Editar Clave de API' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar Cambios' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(callsWithMethod('PUT')).toHaveLength(0);
      expect(toast.success).not.toHaveBeenCalled();
      expect(screen.getByText('Production Key')).toBeInTheDocument();
    });

    it('should send no request when an edited name is discarded with Cancelar', async () => {
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Editar')[0]);
      const dialog = screen.getByRole('dialog', { name: 'Editar Clave de API' });
      await userEvent.type(within(dialog).getByLabelText(/Nombre/), ' edited');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(callsWithMethod('PUT')).toHaveLength(0);
      expect(screen.getByText('Production Key')).toBeInTheDocument();
      expect(screen.queryByText('Production Key edited')).not.toBeInTheDocument();

      // Reopening starts from the saved name, not from the discarded draft.
      await userEvent.click(screen.getAllByTitle('Editar')[0]);
      expect(
        within(screen.getByRole('dialog', { name: 'Editar Clave de API' })).getByLabelText(/Nombre/)
      ).toHaveValue('Production Key');
    });

    it('should ignore Escape while the rename is in flight and finish the rename', async () => {
      const request = deferred<unknown>();
      mockKeyRequest('PUT', '/api/settings/api-keys/key-1', () => request.promise);
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Editar')[0]);
      const dialog = screen.getByRole('dialog', { name: 'Editar Clave de API' });
      await userEvent.type(within(dialog).getByLabelText(/Nombre/), ' 2');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar Cambios' }));
      await within(dialog).findByRole('button', { name: 'Guardando...' });

      await userEvent.keyboard('{Escape}');

      expect(screen.getByRole('dialog', { name: 'Editar Clave de API' })).toBeInTheDocument();
      expect(screen.queryByText('Production Key 2')).not.toBeInTheDocument();

      request.resolve({
        ok: true,
        json: () =>
          Promise.resolve({ success: true, data: { ...mockApiKeys[0], name: 'Production Key 2' } }),
      });

      expect(await screen.findByText('Production Key 2')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(callsWithMethod('PUT')).toHaveLength(1);
      expect(toast.success).toHaveBeenCalledWith('Clave actualizada');
    });

    it('should close the edit modal with Escape', async () => {
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Editar')[0]);
      expect(screen.getByRole('dialog', { name: 'Editar Clave de API' })).toBeInTheDocument();

      await userEvent.keyboard('{Escape}');

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  describe('Delete Key', () => {
    it('should ask for confirmation in a dialog instead of confirm()', async () => {
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Eliminar')[0]);

      const dialog = screen.getByRole('alertdialog', { name: 'Eliminar Clave de API' });
      expect(
        within(dialog).getByText('¿Estás seguro de que deseas eliminar la clave "Production Key"?')
      ).toBeInTheDocument();
      expect(within(dialog).getByText(/Esta acción no se puede deshacer/)).toBeInTheDocument();
      expect(mockConfirm).not.toHaveBeenCalled();
      const deleteCalls = (global.fetch as jest.Mock).mock.calls.filter(
        ([, opts]: [string, RequestInit]) => opts?.method === 'DELETE'
      );
      expect(deleteCalls).toHaveLength(0);
    });

    it('should delete the key when confirmed in the dialog', async () => {
      mockKeyRequest('DELETE', '/api/settings/api-keys/key-1', () =>
        jsonResponse({ success: true })
      );
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Eliminar')[0]);
      const dialog = screen.getByRole('alertdialog', { name: 'Eliminar Clave de API' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));

      await waitFor(() => expect(screen.queryByText('Production Key')).not.toBeInTheDocument());
      expect(global.fetch).toHaveBeenCalledWith('/api/settings/api-keys/key-1', {
        method: 'DELETE',
      });
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(toast.success).toHaveBeenCalledWith('Clave eliminada');
    });

    it('should keep the key when the dialog is cancelled', async () => {
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Eliminar')[0]);
      await userEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancelar' })
      );

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByText('Production Key')).toBeInTheDocument();
      const deleteCalls = (global.fetch as jest.Mock).mock.calls.filter(
        ([, opts]: [string, RequestInit]) => opts?.method === 'DELETE'
      );
      expect(deleteCalls).toHaveLength(0);
    });

    it('should close the delete dialog with Escape', async () => {
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Eliminar')[0]);
      await userEvent.keyboard('{Escape}');

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByText('Production Key')).toBeInTheDocument();
    });

    it('should ignore Escape while the delete is in flight and finish the delete', async () => {
      const request = deferred<unknown>();
      mockKeyRequest('DELETE', '/api/settings/api-keys/key-1', () => request.promise);
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Eliminar')[0]);
      const dialog = screen.getByRole('alertdialog', { name: 'Eliminar Clave de API' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
      expect(await within(dialog).findByRole('button', { name: 'Eliminando...' })).toBeDisabled();

      await userEvent.keyboard('{Escape}');

      expect(screen.getByRole('alertdialog', { name: 'Eliminar Clave de API' })).toBeInTheDocument();
      expect(screen.getByText('Production Key')).toBeInTheDocument();

      request.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(screen.queryByText('Production Key')).not.toBeInTheDocument();
      expect(callsWithMethod('DELETE')).toHaveLength(1);
      expect(toast.success).toHaveBeenCalledWith('Clave eliminada');
    });

    it('should report delete errors with a toast and keep the key', async () => {
      mockKeyRequest('DELETE', '/api/settings/api-keys/key-1', () =>
        jsonResponse({ success: false, error: 'Sin permiso' }, false)
      );
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Eliminar')[0]);
      await userEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Eliminar' })
      );

      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Sin permiso'));
      expect(screen.getByText('Production Key')).toBeInTheDocument();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(mockAlert).not.toHaveBeenCalled();
    });

    it('should report a delete that could not be sent with a toast', async () => {
      mockKeyRequest('DELETE', '/api/settings/api-keys/key-1', () =>
        Promise.reject(new Error('network'))
      );
      await renderLoaded();

      await userEvent.click(screen.getAllByTitle('Eliminar')[0]);
      await userEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Eliminar' })
      );

      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Error al eliminar la clave'));
      expect(mockAlert).not.toHaveBeenCalled();
    });
  });

  describe('Toggle Active', () => {
    it('should call API to toggle active status', async () => {
      (global.fetch as jest.Mock).mockImplementation((url: string, options?: RequestInit) => {
        if (url.includes('/api/settings/api-keys/') && options?.method === 'PUT') {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                data: { ...mockApiKeys[0], isActive: false },
              }),
          });
        }
        if (url === '/api/settings/api-keys') {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                data: mockApiKeys,
              }),
          });
        }
        if (url.includes('/api/locations')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(mockLocationsResponse),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true }),
        });
      });

      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Production Key')).toBeInTheDocument();
      });

      // Find the Desactivar button (Production Key is active)
      const toggleButtons = screen.getAllByText('Desactivar');
      await act(async () => {
        fireEvent.click(toggleButtons[0]);
      });

      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledWith(
          '/api/settings/api-keys/key-1',
          expect.objectContaining({
            method: 'PUT',
            body: JSON.stringify({ isActive: false }),
          })
        );
      });
    });

    it('should update UI after toggling', async () => {
      (global.fetch as jest.Mock).mockImplementation((url: string, options?: RequestInit) => {
        if (url.includes('/api/settings/api-keys/') && options?.method === 'PUT') {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                data: { ...mockApiKeys[0], isActive: false },
              }),
          });
        }
        if (url === '/api/settings/api-keys') {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                data: mockApiKeys,
              }),
          });
        }
        if (url.includes('/api/locations')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(mockLocationsResponse),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true }),
        });
      });

      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Production Key')).toBeInTheDocument();
      });

      // Initially shows "Desactivar" for active key
      expect(screen.getAllByText('Desactivar').length).toBeGreaterThan(0);

      const toggleButtons = screen.getAllByText('Desactivar');
      await act(async () => {
        fireEvent.click(toggleButtons[0]);
      });

      // After toggle, should show "Activar" for that key
      await waitFor(() => {
        // The UI updates optimistically
        const activarButtons = screen.getAllByText('Activar');
        expect(activarButtons.length).toBeGreaterThanOrEqual(1);
      });
    });
  });

  describe('Toggle errors', () => {
    it('should report toggle errors with a toast', async () => {
      mockKeyRequest('PUT', '/api/settings/api-keys/key-1', () =>
        jsonResponse({ success: false, error: 'Sin permiso' }, false)
      );
      await renderLoaded();

      await userEvent.click(screen.getAllByText('Desactivar')[0]);

      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Sin permiso'));
      expect(mockAlert).not.toHaveBeenCalled();
    });

    it('should report a toggle that could not be sent with a toast', async () => {
      mockKeyRequest('PUT', '/api/settings/api-keys/key-1', () =>
        Promise.reject(new Error('network'))
      );
      await renderLoaded();

      await userEvent.click(screen.getAllByText('Desactivar')[0]);

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith('Error al actualizar la clave')
      );
      expect(mockAlert).not.toHaveBeenCalled();
    });
  });

  describe('Toggle button text after an error', () => {
    /** Toggle button and status badge of the "Production Key" card (active on load). */
    function productionCard() {
      const card = screen.getByText('Production Key').closest('.rounded-lg') as HTMLElement;
      return {
        toggle: within(card).getByRole('button', { name: /^(Desactivar|Activar)$/ }),
        badge: within(card).getByText(/^(Activa|Inactiva)$/),
      };
    }

    it.each([
      [
        'the server rejects the change',
        () => jsonResponse({ success: false, error: 'Sin permiso' }, false),
        'Sin permiso',
      ],
      [
        'the request cannot be sent',
        () => Promise.reject(new Error('network')),
        'Error al actualizar la clave',
      ],
    ])('should still read "Desactivar" when %s', async (_label, handler, message) => {
      mockKeyRequest('PUT', '/api/settings/api-keys/key-1', handler);
      await renderLoaded();
      expect(productionCard().toggle).toHaveTextContent('Desactivar');

      await userEvent.click(productionCard().toggle);
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));

      // The key is still active on the server, so the card must not offer "Activar".
      expect(productionCard().toggle).toHaveTextContent('Desactivar');
      expect(productionCard().badge).toHaveTextContent('Activa');
      expect(screen.getAllByRole('button', { name: 'Desactivar' })).toHaveLength(1);
      expect(screen.getAllByRole('button', { name: 'Activar' })).toHaveLength(1);
    });

    it('should read "Desactivar" while the request is pending and "Activar" once it succeeds', async () => {
      const request = deferred<unknown>();
      mockKeyRequest('PUT', '/api/settings/api-keys/key-1', () => request.promise);
      await renderLoaded();

      await userEvent.click(productionCard().toggle);
      expect(productionCard().toggle).toHaveTextContent('Desactivar');

      request.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });

      await waitFor(() => expect(productionCard().toggle).toHaveTextContent('Activar'));
      expect(productionCard().badge).toHaveTextContent('Inactiva');
    });

    it('should send the same change again when retried after an error', async () => {
      mockKeyRequest('PUT', '/api/settings/api-keys/key-1', () =>
        jsonResponse({ success: false, error: 'Sin permiso' }, false)
      );
      await renderLoaded();

      await userEvent.click(productionCard().toggle);
      await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
      await userEvent.click(productionCard().toggle);
      await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));

      // Both attempts ask to deactivate: a failed attempt did not flip the local state.
      expect(callsWithMethod('PUT').map(([, opts]: [string, RequestInit]) => opts.body)).toEqual([
        JSON.stringify({ isActive: false }),
        JSON.stringify({ isActive: false }),
      ]);
    });
  });

  describe('Documentation Link', () => {
    it('should show documentation tip when keys exist', async () => {
      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText(/documentación de API/)).toBeInTheDocument();
      });
    });

    it('should not show documentation tip when no keys', async () => {
      (global.fetch as jest.Mock).mockImplementation((url: string) => {
        if (url === '/api/settings/api-keys') {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                data: [],
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([]),
        });
      });

      render(<ApiKeyManagement {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('No hay claves de API')).toBeInTheDocument();
      });

      expect(screen.queryByText(/documentación de API/)).not.toBeInTheDocument();
    });
  });
});
