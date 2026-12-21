/**
 * Unit tests for DeleteApiKeyDialog
 *
 * - Confirm and cancel call their handlers
 * - While the delete is in flight the dialog cannot be dismissed (Escape,
 *   backdrop, buttons), and it can again once `isDeleting` goes back to false
 */

import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DeleteApiKeyDialog } from '@/components/api/DeleteApiKeyDialog';

describe('DeleteApiKeyDialog', () => {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();

  function dialogElement(isDeleting: boolean) {
    return (
      <DeleteApiKeyDialog
        keyName="Production Key"
        isDeleting={isDeleting}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
  }

  function renderDialog(isDeleting = false) {
    const view = render(dialogElement(isDeleting));
    const backdrop = view.container.querySelector('.bg-black\\/50') as HTMLElement;
    return { ...view, backdrop };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('when idle', () => {
    it('should name the key and offer Eliminar', () => {
      renderDialog();

      const dialog = screen.getByRole('alertdialog', { name: 'Eliminar Clave de API' });
      expect(dialog).toHaveTextContent('¿Estás seguro de que deseas eliminar la clave "Production Key"?');
      expect(screen.getByRole('button', { name: 'Eliminar' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Cancelar' })).toBeEnabled();
    });

    it('should confirm only from the Eliminar button', async () => {
      renderDialog();

      await userEvent.click(screen.getByRole('button', { name: 'Eliminar' }));

      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onCancel).not.toHaveBeenCalled();
    });

    it('should cancel with Escape, Cancelar and the backdrop', async () => {
      const { backdrop } = renderDialog();

      await userEvent.keyboard('{Escape}');
      expect(onCancel).toHaveBeenCalledTimes(1);

      await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
      expect(onCancel).toHaveBeenCalledTimes(2);

      fireEvent.click(backdrop);
      expect(onCancel).toHaveBeenCalledTimes(3);

      expect(onConfirm).not.toHaveBeenCalled();
    });
  });

  describe('while the delete is in flight', () => {
    it('should ignore Escape', async () => {
      renderDialog(true);

      await userEvent.keyboard('{Escape}');

      expect(onCancel).not.toHaveBeenCalled();
      expect(screen.getByRole('alertdialog', { name: 'Eliminar Clave de API' })).toBeInTheDocument();
    });

    it('should show "Eliminando..." and not react to the backdrop or the buttons', () => {
      const { backdrop } = renderDialog(true);

      const confirm = screen.getByRole('button', { name: 'Eliminando...' });
      const cancel = screen.getByRole('button', { name: 'Cancelar' });
      expect(confirm).toBeDisabled();
      expect(cancel).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Eliminar' })).not.toBeInTheDocument();

      fireEvent.click(backdrop);
      fireEvent.click(confirm);
      fireEvent.click(cancel);

      expect(onCancel).not.toHaveBeenCalled();
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it('should accept Escape again once the delete settles', async () => {
      const { rerender } = renderDialog(true);

      await userEvent.keyboard('{Escape}');
      expect(onCancel).not.toHaveBeenCalled();

      rerender(dialogElement(false));

      await userEvent.keyboard('{Escape}');
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Eliminar' })).toBeEnabled();
    });
  });
});
