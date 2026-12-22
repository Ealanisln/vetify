/**
 * Issue #321: sales store their movement with a negative quantity and manual
 * adjustments with a positive one. The reports took the stored sign at face
 * value, so outputs showed as "--12", the net change added them (+32 instead
 * of +8) and "Vendido (90d)" came out negative.
 */
import {
  movementMagnitude,
  sumMovementMagnitudes,
  summarizeMovements,
} from '@/lib/inventory-movements';

describe('inventory movement quantities (#321)', () => {
  describe('movementMagnitude', () => {
    it('returns the size of the movement whatever sign was stored', () => {
      expect(movementMagnitude(-10)).toBe(10);
      expect(movementMagnitude(10)).toBe(10);
    });

    it('accepts Prisma decimals and strings', () => {
      expect(movementMagnitude('-2.50')).toBe(2.5);
      expect(movementMagnitude({ toString: () => '-7' })).toBe(7);
    });

    it('treats a missing or invalid quantity as 0', () => {
      expect(movementMagnitude(null)).toBe(0);
      expect(movementMagnitude('abc')).toBe(0);
    });
  });

  describe('summarizeMovements', () => {
    it('nets entries against outputs stored as negatives', () => {
      const summary = summarizeMovements([
        { type: 'PURCHASE_IN', quantity: 20 },
        { type: 'SALE_OUT', quantity: -10 },
        { type: 'SALE_OUT', quantity: -2 },
      ]);

      expect(summary).toEqual({ totalIn: 20, totalOut: 12, netChange: 8 });
    });

    it('gives the same result when outputs are stored as positives', () => {
      const summary = summarizeMovements([
        { type: 'PURCHASE_IN', quantity: 20 },
        { type: 'ADJUSTMENT_OUT', quantity: 12 },
      ]);

      expect(summary).toEqual({ totalIn: 20, totalOut: 12, netChange: 8 });
    });

    it('classifies every movement type by its direction', () => {
      const summary = summarizeMovements([
        { type: 'PURCHASE_IN', quantity: 1 },
        { type: 'RETURN_IN', quantity: 1 },
        { type: 'ADJUSTMENT_IN', quantity: 1 },
        { type: 'TRANSFER_IN', quantity: 1 },
        { type: 'SALE_OUT', quantity: -1 },
        { type: 'ADJUSTMENT_OUT', quantity: 1 },
        { type: 'TRANSFER_OUT', quantity: 1 },
        { type: 'EXPIRY_OUT', quantity: 1 },
      ]);

      expect(summary).toEqual({ totalIn: 4, totalOut: 4, netChange: 0 });
    });

    it('does not drift with decimals', () => {
      const summary = summarizeMovements([
        { type: 'PURCHASE_IN', quantity: '0.1' },
        { type: 'PURCHASE_IN', quantity: '0.2' },
      ]);

      expect(summary.totalIn).toBe(0.3);
    });

    it('is all zeros without movements', () => {
      expect(summarizeMovements([])).toEqual({ totalIn: 0, totalOut: 0, netChange: 0 });
    });
  });

  describe('sumMovementMagnitudes', () => {
    it('adds up sold units as a positive figure', () => {
      expect(
        sumMovementMagnitudes([{ quantity: -10 }, { quantity: -2 }, { quantity: 3 }])
      ).toBe(15);
    });
  });
});
