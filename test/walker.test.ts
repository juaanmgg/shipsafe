import { afterEach, describe, expect, it } from 'vitest';
import { walk, MAX_FILE_SIZE } from '../src/walker.js';
import { makeProject } from './helpers/tmp-project.js';

let cleanup = () => {};
afterEach(() => cleanup());

async function paths(files: Record<string, string | Buffer>) {
  const p = makeProject(files);
  cleanup = p.cleanup;
  const res = await walk(p.root);
  return { files: res.files.map((f) => f.path).sort(), skipped: res.skipped };
}

describe('walk', () => {
  it('lists text files with posix relative paths and line arrays', async () => {
    const p = makeProject({ 'src/a.ts': 'one\ntwo\r\nthree' });
    cleanup = p.cleanup;
    const { files } = await walk(p.root);
    expect(files).toHaveLength(1);
    expect(files[0]?.path).toBe('src/a.ts');
    expect(files[0]?.lines).toEqual(['one', 'two', 'three']);
  });

  it('always skips node_modules and .git', async () => {
    const { files } = await paths({
      'index.js': 'x',
      'node_modules/pkg/index.js': 'x',
      'packages/app/node_modules/pkg/index.js': 'x',
      '.git/config': 'x',
    });
    expect(files).toEqual(['index.js']);
  });

  it('respects the root .gitignore, including negations and directories', async () => {
    const { files } = await paths({
      '.gitignore': 'dist/\n.env*\n!.env.example\n*.log\n',
      'dist/app.js': 'x',
      '.env': 'SECRET=1',
      '.env.local': 'SECRET=1',
      '.env.example': 'SECRET=',
      'debug.log': 'x',
      'src/main.ts': 'x',
    });
    expect(files).toEqual(['.env.example', '.gitignore', 'src/main.ts']);
  });

  it('keeps gitignored .env files apart, never mixed with the project files', async () => {
    const p = makeProject({
      '.gitignore': '.env*\nsecrets/\n',
      '.env': 'A=1',
      'apps/web/.env.production': 'A=1',
      'secrets/keys.txt': 'A=1',
      'src/main.ts': 'x',
    });
    cleanup = p.cleanup;
    const res = await walk(p.root);
    expect(res.files.map((f) => f.path)).toEqual(['.gitignore', 'src/main.ts']);
    expect(res.ignoredEnvFiles.map((f) => f.path)).toEqual(['.env', 'apps/web/.env.production']);
  });

  it('respects nested .gitignore files relative to their folder', async () => {
    const { files } = await paths({
      'apps/web/.gitignore': 'build/\nsecret.txt\n',
      'apps/web/build/out.js': 'x',
      'apps/web/secret.txt': 'x',
      'apps/web/src/main.ts': 'x',
      'build/keep.js': 'x', // not under apps/web, so not ignored
    });
    expect(files).toEqual(['apps/web/.gitignore', 'apps/web/src/main.ts', 'build/keep.js']);
  });

  it('works without any .gitignore', async () => {
    const { files } = await paths({ 'a.ts': 'x', '.hidden/b.ts': 'x' });
    expect(files).toEqual(['.hidden/b.ts', 'a.ts']);
  });

  it('skips binary files by extension and by content', async () => {
    const { files, skipped } = await paths({
      'logo.png': 'not really an image',
      'data.custom': Buffer.from([0x41, 0x00, 0x42]),
      'ok.ts': 'x',
    });
    expect(files).toEqual(['ok.ts']);
    expect(skipped).toEqual(
      expect.arrayContaining([
        { path: 'logo.png', reason: 'binary' },
        { path: 'data.custom', reason: 'binary' },
      ]),
    );
  });

  it('skips files larger than 1 MB', async () => {
    const { files, skipped } = await paths({
      'big.js': 'a'.repeat(MAX_FILE_SIZE + 1),
      'small.js': 'a',
    });
    expect(files).toEqual(['small.js']);
    expect(skipped).toEqual([{ path: 'big.js', reason: 'too-large' }]);
  });
});
