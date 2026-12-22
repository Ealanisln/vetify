/**
 * Unit tests for EditApiKeyModal
 *
 * - Saving or closing without a new name sends no request
 * - While the rename is in flight the modal cannot be dismissed (Escape,
 *   backdrop, Cancelar, X), and it can again once the request settles
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditApiKeyModal } from '@/components/api/EditApiKeyModal';
import type { ApiKeyData } from '@/components/api/ApiKeyCard';

global.fetch = jest.fn();

const apiKey: ApiKeyData = {
  id: 'key-1',
  name: 'Production Key',
  keyPrefix: 'vfy_abc12345',
  scopes: ['read:pets'],
  lastUsed: null,
  isActive: true,
  expiresAt: null,
  rateLimit: 1000,
  createdAt: '2024-01-01T00:00:00.000Z',
  locationId: null,
  location: null,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, ok = true) {
  return { ok, json: () => Promise.resolve(body) };
}

describe('EditApiKeyModal', () => {
  const onClose = jest.fn();
  const onUpdated = jest.fn();

  function renderModal() {
    const view = render(<EditApiKeyModal apiKey={apiKey} onClose={onClose} onUpdated={onUpdated} />);
    const backdrop = view.container.querySelector('.bg-black\\/50') as HTMLElement;
    return { ...view, backdrop, input: screen.getByLabelText(/Nombre/) };
  }

  /** Types a new name and submits while the PUT stays pending. */
  async function submitPendingRename() {
    const request = deferred<ReturnType<typeof jsonResponse>>();
    (global.fetch as jest.Mock).mockReturnValue(request.promise);
    const rendered = renderModal();

    await userEvent.clear(rendered.input);
    await userEvent.type(rendered.input, 'Renamed Key');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }));
    await screen.findByRole('button', { name: 'Guardando...' });

    return { ...rendered, request };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('closing without changing the name', () => {
    it('should close without a request when saved with the same name', async () => {
      renderModal();

      await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(global.fetch).not.toHaveBeenCalled();
      expect(onUpdated).not.toHaveBeenCalled();
    });

    it('should treat surrounding spaces as the same name', async () => {
      const { input } = renderModal();

      await userEvent.clear(input);
      await userEvent.type(input, '  Production Key  ');
      await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(global.fetch).not.toHaveBeenCalled();
      expect(onUpdated).not.toHaveBeenCalled();
    });

    it.each([
      ['Cancelar', () => userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))],
      ['the X button', () => userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))],
      ['Escape', () => userEvent.keyboard('{Escape}')],
    ])('should discard a typed name without a request when closed with %s', async (_label, close) => {
      const { input } = renderModal();
      await userEvent.type(input, ' edited');

      await close();

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(global.fetch).not.toHaveBeenCalled();
      expect(onUpdated).not.toHaveBeenCalled();
    });

    it('should discard a typed name without a request when the backdrop is clicked', async () => {
      const { input, backdrop } = renderModal();
      await userEvent.type(input, ' edited');

      fireEvent.click(backdrop);

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('while the rename is in flight', () => {
    it('should ignore Escape and keep the modal open', async () => {
      const { request } = await submitPendingRename();

      await userEvent.keyboard('{Escape}');

      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Editar Clave de API' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Guardando...' })).toBeDisabled();

      // The request was sent once and still completes normally.
      const renamed = { ...apiKey, name: 'Renamed Key' };
      request.resolve(jsonResponse({ success: true, data: renamed }));

      await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(renamed));
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/settings/api-keys/key-1',
        expect.objectContaining({ method: 'PUT', body: JSON.stringify({ name: 'Renamed Key' }) })
      );
      expect(onClose).not.toHaveBeenCalled();
    });

    it('should not close from the backdrop, Cancelar or the X button', async () => {
      const { backdrop, request } = await submitPendingRename();

      fireEvent.click(backdrop);
      expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Cerrar' })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

      expect(onClose).not.toHaveBeenCalled();

      request.resolve(jsonResponse({ success: true, data: apiKey }));
      await waitFor(() => expect(onUpdated).toHaveBeenCalledTimes(1));
    });

    it('should accept Escape again after the request fails', async () => {
      const { request } = await submitPendingRename();

      await userEvent.keyboard('{Escape}');
      expect(onClose).not.toHaveBeenCalled();

      request.resolve(jsonResponse({ success: false, error: 'El nombre es muy largo' }, false));

      expect(await screen.findByRole('alert')).toHaveTextContent('El nombre es muy largo');
      expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled();
      expect(onUpdated).not.toHaveBeenCalled();

      await userEvent.keyboard('{Escape}');
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('should accept Escape again after the request cannot be sent', async () => {
      const { request } = await submitPendingRename();

      request.reject(new Error('Failed to fetch'));

      expect(await screen.findByRole('alert')).toHaveTextContent('Failed to fetch');

      await userEvent.keyboard('{Escape}');
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
