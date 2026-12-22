'use client';

import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { useCurrencyCode } from '@/components/providers/CurrencyProvider';
import {
  formatCajaAmount,
  formatClosingDifference,
  type ClosingDifferenceKind,
  type ClosureSummaryData
} from './closing';

export const DIFFERENCE_TEXT_COLORS: Record<ClosingDifferenceKind, string> = {
  exact: 'text-green-600 dark:text-green-400',
  surplus: 'text-amber-600 dark:text-amber-400',
  shortage: 'text-red-600 dark:text-red-400'
};

interface ClosureSummaryProps {
  summary: ClosureSummaryData;
}

export function ClosureSummary({ summary }: ClosureSummaryProps) {
  const { difference } = summary;
  const currencyCode = useCurrencyCode();

  return (
    <div
      className="bg-muted rounded-lg p-4 border border-gray-200 dark:border-gray-700"
      data-testid="closure-summary"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h4 className="font-medium text-foreground">Resumen de Cierre</h4>
        {summary.closedAt && (
          <p className="text-xs text-muted-foreground">
            Cerrada el {format(new Date(summary.closedAt), "d 'de' MMMM yyyy, HH:mm", { locale: es })}
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
        <div>
          <p className="text-muted-foreground">Efectivo esperado</p>
          <p className="font-medium text-foreground">{formatCajaAmount(summary.expectedAmount, currencyCode)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Efectivo contado</p>
          <p className="font-medium text-foreground">{formatCajaAmount(summary.finalAmount, currencyCode)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Diferencia</p>
          <p className={`font-medium ${DIFFERENCE_TEXT_COLORS[difference.kind]}`}>
            {formatClosingDifference(difference, currencyCode)}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Cerrada por</p>
          <p className="font-medium text-foreground">{summary.closedByName || 'Sin registro'}</p>
        </div>
      </div>
    </div>
  );
}
