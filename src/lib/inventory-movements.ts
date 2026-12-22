/**
 * Reading inventory movement quantities.
 *
 * The direction of a movement is its type (`*_IN` adds stock, `*_OUT` removes
 * it). The stored quantity is not reliable as a sign: sales write it negative,
 * manual adjustments and transfers write it positive. Readers must take the
 * magnitude and let the type decide the direction.
 */

type Quantity = number | string | { toString(): string } | null | undefined;

interface MovementLike {
  type: string;
  quantity: Quantity;
}

export const IN_MOVEMENT_TYPES: readonly string[] = [
  'PURCHASE_IN',
  'RETURN_IN',
  'ADJUSTMENT_IN',
  'TRANSFER_IN',
];

export const OUT_MOVEMENT_TYPES: readonly string[] = [
  'SALE_OUT',
  'ADJUSTMENT_OUT',
  'TRANSFER_OUT',
  'EXPIRY_OUT',
];

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Size of a movement, without the sign it happened to be stored with. */
export function movementMagnitude(quantity: Quantity): number {
  const value = Math.abs(Number(quantity));
  return Number.isFinite(value) ? value : 0;
}

/** Total units across movements, as a positive figure. */
export function sumMovementMagnitudes(movements: Array<{ quantity: Quantity }>): number {
  return round2(movements.reduce((sum, m) => sum + movementMagnitude(m.quantity), 0));
}

/** Entries, outputs and net change (entries minus outputs). */
export function summarizeMovements(movements: MovementLike[]): {
  totalIn: number;
  totalOut: number;
  netChange: number;
} {
  const totalIn = sumMovementMagnitudes(
    movements.filter((m) => IN_MOVEMENT_TYPES.includes(m.type))
  );
  const totalOut = sumMovementMagnitudes(
    movements.filter((m) => OUT_MOVEMENT_TYPES.includes(m.type))
  );
  return { totalIn, totalOut, netChange: round2(totalIn - totalOut) };
}
