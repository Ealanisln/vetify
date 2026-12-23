import { getClosingDifference, toClosureSummary } from '@/components/caja/closing';

describe('getClosingDifference (#315)', () => {
  it('reports a shortage when less cash was counted than expected', () => {
    expect(getClosingDifference(1928, 1900)).toEqual({ kind: 'shortage', amount: 28 });
  });

  it('reports a surplus when more cash was counted than expected', () => {
    expect(getClosingDifference(1928, 1950.5)).toEqual({ kind: 'surplus', amount: 22.5 });
  });

  it('reports no difference when both match', () => {
    expect(getClosingDifference(1928, 1928)).toEqual({ kind: 'exact', amount: 0 });
  });

  it('does not invent a difference out of floating point noise', () => {
    expect(getClosingDifference(0.1 + 0.2, 0.3)).toEqual({ kind: 'exact', amount: 0 });
  });
});

describe('toClosureSummary (#315)', () => {
  it('reads the decimal strings that POST /api/caja/close returns', () => {
    const summary = toClosureSummary({
      id: 'd1',
      closedAt: '2026-12-22T01:00:00.000Z',
      expectedAmount: '1928',
      finalAmount: '1900',
      difference: '-28',
      closedBy: { name: 'Ana' },
    });

    expect(summary).toEqual({
      drawerId: 'd1',
      closedAt: '2026-12-22T01:00:00.000Z',
      expectedAmount: 1928,
      finalAmount: 1900,
      difference: { kind: 'shortage', amount: 28 },
      closedByName: 'Ana',
    });
  });

  it('derives the difference when the drawer has none stored', () => {
    const summary = toClosureSummary({
      id: 'd1',
      expectedAmount: 1000,
      finalAmount: 1010,
      difference: null,
    });

    expect(summary?.difference).toEqual({ kind: 'surplus', amount: 10 });
  });

  it('returns null when the drawer was never counted', () => {
    expect(toClosureSummary({ id: 'd1', expectedAmount: null, finalAmount: null })).toBeNull();
    expect(toClosureSummary(null)).toBeNull();
  });
});
