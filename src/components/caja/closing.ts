import { DEFAULT_CURRENCY, formatMoney } from '@/lib/currency';

export type ClosingDifferenceKind = 'exact' | 'surplus' | 'shortage';

export interface ClosingDifference {
  kind: ClosingDifferenceKind;
  /** Absolute value, rounded to cents */
  amount: number;
}

export const CLOSING_DIFFERENCE_LABELS: Record<ClosingDifferenceKind, string> = {
  exact: 'Sin diferencia',
  surplus: 'Sobrante',
  shortage: 'Faltante'
};

const toCents = (value: number) => Math.round(value * 100);

/**
 * Compares the cash counted at closing against the cash the drawer should hold.
 * Works in cents so floating point noise never shows up as a difference.
 */
export function getClosingDifference(expected: number, counted: number): ClosingDifference {
  const cents = toCents(counted) - toCents(expected);

  if (cents === 0) return { kind: 'exact', amount: 0 };

  return {
    kind: cents > 0 ? 'surplus' : 'shortage',
    amount: Math.abs(cents) / 100
  };
}

/**
 * Caja amounts use the app's money formatter, with the decimals of the
 * clinic's currency: "$1,190.00", the same as Inventory and the ticket.
 */
export function formatCajaAmount(value: number, currencyCode: string = DEFAULT_CURRENCY): string {
  return formatMoney(value, currencyCode);
}

/** "Faltante de $28.00", "Sobrante de $22.00" or "Sin diferencia" */
export function formatClosingDifference(
  difference: ClosingDifference,
  currencyCode: string = DEFAULT_CURRENCY
): string {
  if (difference.kind === 'exact') return CLOSING_DIFFERENCE_LABELS.exact;
  return `${CLOSING_DIFFERENCE_LABELS[difference.kind]} de ${formatCajaAmount(difference.amount, currencyCode)}`;
}

export interface ClosureSummaryData {
  drawerId: string;
  closedAt?: string;
  expectedAmount: number;
  finalAmount: number;
  difference: ClosingDifference;
  closedByName?: string;
}

type Amount = number | string | null | undefined;

interface ClosedDrawerLike {
  id: string;
  closedAt?: string | Date | null;
  expectedAmount?: Amount;
  finalAmount?: Amount;
  difference?: Amount;
  closedBy?: { name?: string | null } | null;
}

const toNumber = (value: Amount): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Normalizes a closed drawer, as returned by POST /api/caja/close (decimals as
 * strings) or GET /api/caja (decimals as numbers), into what the summary shows.
 */
export function toClosureSummary(drawer: ClosedDrawerLike | null | undefined): ClosureSummaryData | null {
  if (!drawer) return null;

  const expectedAmount = toNumber(drawer.expectedAmount);
  const finalAmount = toNumber(drawer.finalAmount);
  if (expectedAmount === null || finalAmount === null) return null;

  const storedDifference = toNumber(drawer.difference);
  const difference =
    storedDifference === null
      ? getClosingDifference(expectedAmount, finalAmount)
      : getClosingDifference(0, storedDifference);

  return {
    drawerId: drawer.id,
    ...(drawer.closedAt && { closedAt: new Date(drawer.closedAt).toISOString() }),
    expectedAmount,
    finalAmount,
    difference,
    ...(drawer.closedBy?.name && { closedByName: drawer.closedBy.name })
  };
}
