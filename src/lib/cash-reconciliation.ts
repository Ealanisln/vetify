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
