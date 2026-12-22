'use client';

import { useEffect, useState } from 'react';
import { ArrowDownTrayIcon, ArrowUpTrayIcon } from '@heroicons/react/24/outline';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { useCurrencyCode } from '@/components/providers/CurrencyProvider';
import { formatCajaAmount } from './closing';

export type CashMovementType = 'DEPOSIT' | 'WITHDRAWAL';

interface CashMovementFormProps {
  drawerId: string;
  /** Cash the drawer holds right now; null when it could not be calculated */
  availableCash: number | null;
  canOperate?: boolean;
  /** Called when a form opens, so the caller can refresh the available cash */
  onOpen?: () => void;
  /** Called after the movement was saved */
  onRegistered?: () => void | Promise<void>;
}

const COPY: Record<CashMovementType, { title: string; action: string; success: string; hint: string }> = {
  DEPOSIT: {
    title: 'Entrada de efectivo',
    action: 'Registrar entrada',
    success: 'Entrada de efectivo registrada',
    hint: 'Por ejemplo: cambio de fondo o aportación del dueño.'
  },
  WITHDRAWAL: {
    title: 'Salida de efectivo',
    action: 'Registrar salida',
    success: 'Salida de efectivo registrada',
    hint: 'Por ejemplo: pago a proveedor o retiro a la caja fuerte.'
  }
};

const toCents = (value: number) => Math.round(value * 100);

/**
 * Cash in and cash out on the open drawer (#314): amount and reason. The
 * server checks the drawer, the permission and the cash available again.
 */
export function CashMovementForm({
  drawerId,
  availableCash,
  canOperate = true,
  onOpen,
  onRegistered
}: CashMovementFormProps) {
  const currencyCode = useCurrencyCode();
  const [type, setType] = useState<CashMovementType | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const reset = () => {
    setType(null);
    setAmount('');
    setReason('');
    setError(null);
  };

  // A half-typed movement belongs to one drawer: drop it when the drawer changes
  useEffect(() => {
    setType(null);
    setAmount('');
    setReason('');
    setError(null);
  }, [drawerId]);

  const open = (nextType: CashMovementType) => {
    setType(nextType);
    setError(null);
    onOpen?.();
  };

  const validate = (): string | null => {
    const value = Number(amount);
    if (amount.trim() === '' || !Number.isFinite(value) || value <= 0) {
      return 'El monto debe ser mayor a cero';
    }
    if (Math.abs(toCents(value) - value * 100) > 1e-6) {
      return 'El monto no puede tener más de dos decimales';
    }
    if (!reason.trim()) {
      return 'Escribe el motivo del movimiento';
    }
    if (type === 'WITHDRAWAL' && availableCash !== null && toCents(value) > toCents(availableCash)) {
      return `No se puede retirar ${formatCajaAmount(value, currencyCode)}: en la caja hay ${formatCajaAmount(availableCash, currencyCode)}.`;
    }
    return null;
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!type || isSaving) return;

    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/caja/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drawerId,
          type,
          amount: Number(amount),
          reason: reason.trim()
        })
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.error || 'No se pudo registrar el movimiento. Intenta de nuevo.');
        // The cash shown may be stale (a sale or another movement came in)
        onOpen?.();
        return;
      }

      toast.success(COPY[type].success);
      reset();
      await onRegistered?.();
    } catch (requestError) {
      console.error('Error registering cash movement:', requestError);
      setError('No se pudo registrar el movimiento. Revisa tu conexión e intenta de nuevo.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!type) {
    const disabledTitle = !canOperate ? 'No tienes permisos para operar la caja' : undefined;
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => open('DEPOSIT')}
          disabled={!canOperate}
          title={disabledTitle}
        >
          <ArrowDownTrayIcon className="h-4 w-4 mr-2" />
          Registrar entrada
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => open('WITHDRAWAL')}
          disabled={!canOperate}
          title={disabledTitle}
        >
          <ArrowUpTrayIcon className="h-4 w-4 mr-2" />
          Registrar salida
        </Button>
      </div>
    );
  }

  const copy = COPY[type];

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-4 border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-white dark:bg-gray-800"
      data-testid="cash-movement-form"
    >
      <div>
        <h4 className="font-medium text-foreground">{copy.title}</h4>
        <p className="text-sm text-muted-foreground">
          {availableCash !== null
            ? `Efectivo en caja: ${formatCajaAmount(availableCash, currencyCode)}`
            : 'No se pudo calcular el efectivo en caja.'}
        </p>
      </div>

      <div>
        <label className="form-label" htmlFor="cash-movement-amount">
          Monto
        </label>
        <input
          id="cash-movement-amount"
          type="number"
          min="0.01"
          step="0.01"
          inputMode="decimal"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setError(null);
          }}
          placeholder="0.00"
          className="form-input"
        />
      </div>

      <div>
        <label className="form-label" htmlFor="cash-movement-reason">
          Motivo
        </label>
        <input
          id="cash-movement-reason"
          type="text"
          maxLength={200}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setError(null);
          }}
          aria-describedby="cash-movement-reason-hint"
          className="form-input"
        />
        <p id="cash-movement-reason-hint" className="mt-1 text-xs text-muted-foreground">
          {copy.hint}
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-3 text-sm text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={isSaving} className="flex-1">
          {isSaving ? 'Registrando...' : copy.action}
        </Button>
        <Button type="button" variant="outline" onClick={reset} disabled={isSaving} className="flex-1">
          Cancelar
        </Button>
      </div>
    </form>
  );
}
