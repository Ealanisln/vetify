/**
 * @jest-environment ./__tests__/utils/jsdom-timezone-environment.cjs
 * @timezone America/Mexico_City
 *
 * Issue #320: an expiration date captured as 05/Ene/2027 was listed as
 * 4/1/2027, because the stored UTC midnight was printed in local time. This
 * file runs in Mexico City time whatever the machine's zone is (CI runs in
 * UTC, where the bug cannot show).
 */
import {
  daysUntilExpiration,
  expirationLabel,
  formatExpirationDate,
} from '@/components/inventory/expiration';

describe('inventory expiration dates west of UTC (#320)', () => {
  it('runs in a timezone where the bug shows', () => {
    // UTC midnight of Jan 5 is still Jan 4 in Mexico City.
    expect(new Date('2027-01-05T00:00:00.000Z').getDate()).toBe(4);
  });

  describe('formatExpirationDate', () => {
    it('shows the captured day for a stored UTC midnight', () => {
      expect(formatExpirationDate('2027-01-05T00:00:00.000Z')).toBe('5 ene 2027');
    });

    it('accepts a Date and a date-only string', () => {
      expect(formatExpirationDate(new Date('2027-01-05T00:00:00.000Z'))).toBe('5 ene 2027');
      expect(formatExpirationDate('2027-01-05')).toBe('5 ene 2027');
    });

    it('shows a dash when the product has no expiration date', () => {
      expect(formatExpirationDate(null)).toBe('-');
      expect(formatExpirationDate(undefined)).toBe('-');
      expect(formatExpirationDate('')).toBe('-');
    });
  });

  describe('daysUntilExpiration', () => {
    // 21/Dic/2026 at 20:00 in Mexico City, already Dec 22 in UTC.
    const eveningOfDec21 = new Date('2026-12-22T02:00:00.000Z');

    it('counts calendar days from the local day', () => {
      expect(daysUntilExpiration('2027-01-05T00:00:00.000Z', eveningOfDec21)).toBe(15);
    });

    it('is 0 on the expiration day, at any hour', () => {
      expect(daysUntilExpiration('2026-12-21T00:00:00.000Z', eveningOfDec21)).toBe(0);
      const morningOfDec21 = new Date('2026-12-21T14:00:00.000Z');
      expect(daysUntilExpiration('2026-12-21T00:00:00.000Z', morningOfDec21)).toBe(0);
    });

    it('is negative once the day has passed', () => {
      expect(daysUntilExpiration('2026-12-20T00:00:00.000Z', eveningOfDec21)).toBe(-1);
    });
  });

  describe('expirationLabel', () => {
    it('describes the days left in Spanish', () => {
      expect(expirationLabel(-3)).toBe('Vencido');
      expect(expirationLabel(0)).toBe('Vence hoy');
      expect(expirationLabel(1)).toBe('1 día');
      expect(expirationLabel(15)).toBe('15 días');
    });
  });
});
