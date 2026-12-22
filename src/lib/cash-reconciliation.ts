/**
 * Cash reconciliation helpers shared by the drawer and shift routes.
 * The expected cash of a drawer (or shift) is its opening amount plus the
 * net of its own movements, never a sum of sales by time window.
 */

/** Movement types that put cash into the drawer; every other type takes it out. */
export const CASH_INCOME_TYPES: readonly string[] = ['SALE_CASH', 'DEPOSIT', 'ADJUSTMENT_IN'];

export interface CashMovementGroup {
  type: string;
  _sum: { amount: unknown };
}

export interface CashMovementSummary {
  totalIncome: number;
  totalExpenses: number;
  netTotal: number;
}

/** Rounds to cents, so sums of decimals do not carry binary float noise. */
export function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

/** Totals a `cashTransaction.groupBy({ by: ['type'], _sum: { amount } })` result. */
export function summarizeCashMovements(groups: CashMovementGroup[]): CashMovementSummary {
  let totalIncome = 0;
  let totalExpenses = 0;

  for (const group of groups) {
    const amount = Number(group._sum.amount || 0);
    if (CASH_INCOME_TYPES.includes(group.type)) {
      totalIncome += amount;
    } else {
      totalExpenses += amount;
    }
  }

  return {
    totalIncome: roundMoney(totalIncome),
    totalExpenses: roundMoney(totalExpenses),
    netTotal: roundMoney(totalIncome - totalExpenses),
  };
}

/**
 * Cash a drawer (or shift) should hold: its opening amount plus the net of its
 * own movements (sales, refunds, cash in, cash out and adjustments).
 */
export function expectedCash(openingAmount: unknown, groups: CashMovementGroup[]): number {
  return roundMoney(Number(openingAmount || 0) + summarizeCashMovements(groups).netTotal);
}

/** Movement types a person registers by hand on an open drawer. */
export const MANUAL_CASH_MOVEMENT_TYPES = ['DEPOSIT', 'WITHDRAWAL'] as const;
export type ManualCashMovementType = (typeof MANUAL_CASH_MOVEMENT_TYPES)[number];

/** True when the movement adds cash to the drawer. */
export function isCashIncome(type: string): boolean {
  return CASH_INCOME_TYPES.includes(type);
}
