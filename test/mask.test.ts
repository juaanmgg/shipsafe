import { describe, expect, it } from 'vitest';
import { maskLine, maskSecret } from '../src/mask.js';

const ANTHROPIC = 'sk-ant-api03-FAKE-TEST-0000000000000000000000000000000000000a1b2';

describe('maskSecret', () => {
  it('keeps a recognizable prefix and the last 4 chars', () => {
    expect(maskSecret(ANTHROPIC)).toBe('sk-ant-****…a1b2');
  });

  it('never reveals more than 40% of the secret', () => {
    for (const s of [ANTHROPIC, 'AKIAFAKETEST00000000', 'abcdefghijkl', 'sk_live_FAKE0000000']) {
      const visible = maskSecret(s).replace('****…', '').length;
      expect(visible).toBeLessThanOrEqual(Math.floor(s.length * 0.4));
      expect(maskSecret(s)).not.toContain(s);
    }
  });

  it('fully hides very short values', () => {
    expect(maskSecret('abc123')).toBe('****');
  });
});

describe('maskLine', () => {
  it('replaces every occurrence of the secret and trims the line', () => {
    const line = `  const k = "${ANTHROPIC}"; // ${ANTHROPIC}`;
    const out = maskLine(line, [ANTHROPIC]);
    expect(out).not.toContain(ANTHROPIC);
    expect(out).toBe('const k = "sk-ant-****…a1b2"; // sk-ant-****…a1b2');
  });

  it('shortens very long lines', () => {
    expect(maskLine('x'.repeat(500), []).length).toBeLessThanOrEqual(120);
  });
});
