import { describe, expect, it } from 'vitest';
import { CRITICAL_CAP, computeScore, hasBlockingFindings, summarize } from '../src/score.js';
import type { Severity } from '../src/types.js';

const f = (ruleId: string, severity: Severity) => ({ ruleId, severity });

describe('computeScore', () => {
  it('is 100 with no findings', () => {
    expect(computeScore([])).toBe(100);
  });

  it('penalizes once per distinct rule, not per finding', () => {
    expect(computeScore([f('A', 'high')])).toBe(85);
    expect(computeScore([f('A', 'high'), f('A', 'high'), f('A', 'high')])).toBe(85);
    expect(computeScore([f('A', 'high'), f('B', 'medium'), f('C', 'low')])).toBe(78);
  });

  it(`caps the score at ${CRITICAL_CAP} when there is any critical finding`, () => {
    // A single critical would otherwise give 100 - 30 = 70.
    expect(computeScore([f('A', 'critical')])).toBe(CRITICAL_CAP);
    expect(computeScore([f('A', 'critical'), f('B', 'low')])).toBe(CRITICAL_CAP);
    // Lower scores are not raised by the cap.
    expect(computeScore([f('A', 'critical'), f('B', 'critical'), f('C', 'high')])).toBe(25);
  });

  it('penalizes a rule with mixed severities by its most severe finding', () => {
    expect(computeScore([f('A', 'high'), f('A', 'critical'), f('A', 'high')])).toBe(CRITICAL_CAP);
    expect(computeScore([f('A', 'low'), f('A', 'high')])).toBe(85);
  });

  it('never goes below 0', () => {
    const many = Array.from({ length: 10 }, (_, i) => f(`R${i}`, 'critical'));
    expect(computeScore(many)).toBe(0);
  });
});

describe('summarize / hasBlockingFindings', () => {
  it('counts findings per severity', () => {
    expect(summarize([f('A', 'critical'), f('A', 'critical'), f('B', 'low')])).toEqual({
      critical: 2,
      high: 0,
      medium: 0,
      low: 1,
    });
  });

  it('blocks only on critical or high', () => {
    expect(hasBlockingFindings([f('A', 'medium'), f('B', 'low')])).toBe(false);
    expect(hasBlockingFindings([f('A', 'high')])).toBe(true);
    expect(hasBlockingFindings([f('A', 'critical')])).toBe(true);
  });
});
