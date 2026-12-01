import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { promisify } from 'node:util';
import fg from 'fast-glob';
import ignore, { type Ignore } from 'ignore';
import type { SourceFile } from './types.js';

/** Always skipped, even without a .gitignore. */
const ALWAYS_IGNORED = ['**/node_modules/**', '**/.git/**'];

/** .env, .env.local, .env.production... (whatever .gitignore says, they are read separately). */
const ENV_FILE = /^\.env(?:\.[\w.-]+)?$/;

export const MAX_FILE_SIZE = 1024 * 1024; // 1 MB

const BINARY_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'bmp', 'tiff', 'psd',
  'mp3', 'mp4', 'mov', 'avi', 'webm', 'wav', 'ogg', 'flac',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'zip', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'tar',
  'pdf', 'exe', 'dll', 'so', 'dylib', 'bin', 'wasm', 'class', 'jar',
  'sqlite', 'db', 'lockb',
]); // prettier-ignore

export type SkipReason = 'binary' | 'too-large';

export interface WalkResult {
  files: SourceFile[];
  /** .env files excluded by .gitignore: local secrets, read only for public-prefixed values. */
  ignoredEnvFiles: SourceFile[];
  skipped: { path: string; reason: SkipReason }[];
}

interface GitignoreScope {
  dir: string; // relative dir ("" for root), posix
  ig: Ignore;
}

function isIgnored(path: string, scopes: GitignoreScope[]): boolean {
  for (const { dir, ig } of scopes) {
    if (dir === '' || path.startsWith(`${dir}/`)) {
      const rel = dir === '' ? path : path.slice(dir.length + 1);
      if (ig.ignores(rel)) return true;
    }
  }
  return false;
}

function looksBinary(buf: Buffer): boolean {
  const end = Math.min(buf.length, 8000);
  for (let i = 0; i < end; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

const execFileAsync = promisify(execFile);

/**
 * Paths that git tracks under `root`, relative to it (`git ls-files`). Undefined when `root` is not
 * inside a git repository or git is not installed. It only reads the local index: no network.
 */
export async function gitTrackedFiles(root: string): Promise<Set<string> | undefined> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      // fsmonitor off: never start a helper program configured in the repository.
      ['-c', 'core.fsmonitor=false', 'ls-files', '-z', '--cached'],
      { cwd: root, maxBuffer: 256 * 1024 * 1024, timeout: 30_000, windowsHide: true },
    );
    return new Set(stdout.split('\0').filter(Boolean));
  } catch {
    return undefined;
  }
}

/**
 * Lists the project's files, honouring every .gitignore in the tree and skipping
 * node_modules, .git, binary files and files larger than 1 MB. Inside a git repository, each file
 * says whether git tracks it.
 */
export async function walk(root: string): Promise<WalkResult> {
  const entries = await fg('**/*', {
    cwd: root,
    dot: true,
    onlyFiles: true,
    followSymbolicLinks: false,
    ignore: ALWAYS_IGNORED,
  });
  entries.sort();

  const scopes: GitignoreScope[] = [];
  for (const entry of entries) {
    if (posix.basename(entry) !== '.gitignore') continue;
    const dir = posix.dirname(entry);
    const rules = await readFile(join(root, entry), 'utf8');
    scopes.push({ dir: dir === '.' ? '' : dir, ig: ignore().add(rules) });
  }

  const tracked = await gitTrackedFiles(root);

  const result: WalkResult = { files: [], ignoredEnvFiles: [], skipped: [] };
  for (const path of entries) {
    const isEnv = ENV_FILE.test(posix.basename(path));
    // A .env file committed before it was added to .gitignore is still in the repository.
    const ignored = isIgnored(path, scopes) && !(isEnv && tracked?.has(path));
    if (ignored && !isEnv) continue;

    const ext = posix.extname(path).slice(1).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      result.skipped.push({ path, reason: 'binary' });
      continue;
    }
    const abs = join(root, path);
    if ((await stat(abs)).size > MAX_FILE_SIZE) {
      result.skipped.push({ path, reason: 'too-large' });
      continue;
    }
    const buf = await readFile(abs);
    if (looksBinary(buf)) {
      result.skipped.push({ path, reason: 'binary' });
      continue;
    }
    const content = buf.toString('utf8');
    const file: SourceFile = { path, content, lines: content.split(/\r?\n/) };
    if (tracked) file.tracked = tracked.has(path);
    if (ignored) result.ignoredEnvFiles.push(file);
    else result.files.push(file);
  }
  return result;
}
