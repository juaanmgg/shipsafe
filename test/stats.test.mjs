import { describe, expect, it } from 'vitest';
import { binomCdf, clopperPearson } from '../scripts/lib/stats.mjs';

describe('binomCdf', () => {
  it('matches known values', () => {
    expect(binomCdf(0, 1, 0.5)).toBeCloseTo(0.5, 10);
    expect(binomCdf(5, 10, 0.5)).toBeCloseTo(0.623046875, 10);
    expect(binomCdf(10, 10, 0.3)).toBe(1);
    expect(binomCdf(-1, 10, 0.3)).toBe(0);
  });
});

describe('clopperPearson (95%)', () => {
  it('gives the exact closed form when all trials succeed', () => {
    // x = n: lower = (alpha/2)^(1/n)
    const { lower, upper } = clopperPearson(20, 20);
    expect(lower).toBeCloseTo(0.025 ** (1 / 20), 6); // 0.8316
    expect(upper).toBe(1);
  });

  it('gives the exact closed form when no trial succeeds', () => {
    const { lower, upper } = clopperPearson(0, 10);
    expect(lower).toBe(0);
    expect(upper).toBeCloseTo(1 - 0.025 ** (1 / 10), 6); // 0.3085
  });

  it('matches reference values for intermediate proportions', () => {
    // Reference values from R: binom.test(5, 10)$conf.int and binom.test(18, 20)$conf.int
    const half = clopperPearson(5, 10);
    expect(half.lower).toBeCloseTo(0.187086, 5);
    expect(half.upper).toBeCloseTo(0.812914, 5);
    const ninety = clopperPearson(18, 20);
    expect(ninety.lower).toBeCloseTo(0.683017, 5);
    expect(ninety.upper).toBeCloseTo(0.987651, 5);
  });

  it('rejects invalid input', () => {
    expect(() => clopperPearson(3, 2)).toThrow();
    expect(() => clopperPearson(1, 0)).toThrow();
  });
});
