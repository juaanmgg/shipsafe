import { describe, expect, it } from 'vitest';
import { EXIT_OK, EXIT_USAGE, parseArgs, run, type Io } from '../src/run.js';
import { TOOL_NAME, VERSION } from '../src/meta.js';

function captureIo() {
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = { stdout: (t) => out.push(t), stderr: (t) => err.push(t) };
  return { io, out: () => out.join(''), err: () => err.join('') };
}

describe('parseArgs', () => {
  it('defaults to the current folder, pretty output and English', () => {
    expect(parseArgs([], captureIo().io)).toEqual({ path: '.', json: false, lang: 'en' });
  });

  it('reads path, --json and --lang', () => {
    expect(parseArgs(['./app', '--json', '--lang', 'es'], captureIo().io)).toEqual({
      path: './app',
      json: true,
      lang: 'es',
    });
  });

  it('rejects unsupported languages', () => {
    expect(() => parseArgs(['--lang', 'fr'], captureIo().io)).toThrow();
  });
});

describe('run', () => {
  it('returns a usage error for a missing folder', async () => {
    const c = captureIo();
    expect(await run(['./does-not-exist-123'], c.io)).toBe(EXIT_USAGE);
    expect(c.err()).toContain('is not a folder');
  });

  it('returns a usage error for an unknown flag', async () => {
    expect(await run(['--nope'], captureIo().io)).toBe(EXIT_USAGE);
  });

  it('prints the version from package.json', async () => {
    const c = captureIo();
    expect(await run(['--version'], c.io)).toBe(EXIT_OK);
    expect(c.out().trim()).toBe(VERSION);
  });

  it('uses the centralized tool name in --help', async () => {
    const c = captureIo();
    expect(await run(['--help'], c.io)).toBe(EXIT_OK);
    expect(c.out()).toContain(`Usage: ${TOOL_NAME}`);
  });
});
