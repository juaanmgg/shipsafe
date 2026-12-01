import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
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

/** Runs git in a test folder, with no global or system config. */
function git(cwd: string, ...args: string[]) {
  execFileSync('git', args, {
    cwd,
    stdio: 'ignore',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  });
}

describe('walk inside a git repository', () => {
  it('leaves tracked undefined when the folder is not a git repository', async () => {
    const p = makeProject({ '.env': 'A=1', 'src/a.ts': 'x' });
    cleanup = p.cleanup;
    const { files } = await walk(p.root);
    expect(files.map((f) => f.tracked)).toEqual([undefined, undefined]);
  });

  it('marks which files git tracks', async () => {
    const p = makeProject({
      '.gitignore': '.env.dev\n',
      '.env': 'A=1',
      '.env.local': 'A=1',
      '.env.dev': 'A=1',
      'src/a.ts': 'x',
    });
    cleanup = p.cleanup;
    git(p.root, 'init', '-q');
    git(p.root, 'add', '.gitignore', '.env', 'src/a.ts');
    const res = await walk(p.root);
    const tracked = Object.fromEntries(res.files.map((f) => [f.path, f.tracked]));
    expect(tracked).toEqual({
      '.env': true,
      '.env.local': false,
      '.gitignore': true,
      'src/a.ts': true,
    });
    expect(res.ignoredEnvFiles.map((f) => [f.path, f.tracked])).toEqual([['.env.dev', false]]);
  });

  it('treats a gitignored .env file that was committed anyway as part of the project', async () => {
    const p = makeProject({ '.gitignore': '.env\n', '.env': 'A=1' });
    cleanup = p.cleanup;
    git(p.root, 'init', '-q');
    git(p.root, 'add', '-f', '.env');
    const res = await walk(p.root);
    expect(res.files.map((f) => [f.path, f.tracked])).toEqual([
      ['.env', true],
      ['.gitignore', false],
    ]);
    expect(res.ignoredEnvFiles).toEqual([]);
  });

  it('uses paths relative to the scanned folder when it is a sub-folder of the repository', async () => {
    const p = makeProject({ 'apps/web/.env': 'A=1', 'apps/web/.env.local': 'A=1' });
    cleanup = p.cleanup;
    git(p.root, 'init', '-q');
    git(p.root, 'add', 'apps/web/.env');
    const res = await walk(join(p.root, 'apps/web'));
    expect(res.files.map((f) => [f.path, f.tracked])).toEqual([
      ['.env', true],
      ['.env.local', false],
    ]);
  });
});
