#!/usr/bin/env node
// Builds a corpus of public Lovable + Supabase apps for measuring vibescan.
//
// Usage: node scripts/collect-lovable-corpus.mjs [outDir] [--target 300] [--seed 42] [--since 2026-01-01]
//   outDir defaults to ~/vibescan-corpus-lovable (keep it OUTSIDE the repo)
//
// 1. GitHub code search for READMEs containing "Welcome to your Lovable project", sliced by
//    README size to get past the 1000-results-per-query limit.
// 2. One repo per owner (variety), seeded shuffle.
// 3. GraphQL checks, without cloning: not a fork, not archived, last commit on the default
//    branch on or after --since, and @supabase/supabase-js in package.json.
// 4. Shallow clone into apps/<id>, where <id> is an HMAC of the repo name with a random salt.
//    The salt and the id -> repo mapping are written ONLY to repos.private.json; deleting that
//    file makes the ids impossible to link back to repos.
//
// The cloned code is untrusted data: this script never installs, builds or runs anything from
// it. Clones are made without checkout hooks, LFS, submodules or symlinks, and .git is removed.
// No key found in these repos is ever tested against any service.

import { execFile } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const opts = { target: 300, seed: 42, since: '2026-01-01', positional: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--target') opts.target = Number(argv[++i]);
    else if (argv[i] === '--seed') opts.seed = Number(argv[++i]);
    else if (argv[i] === '--since') opts.since = argv[++i];
    else opts.positional.push(argv[i]);
  }
  const [out = join(homedir(), 'vibescan-corpus-lovable')] = opts.positional;
  return { ...opts, out: resolve(out) };
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(items, rand) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function gh(args) {
  const { stdout } = await run('gh', args, { maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(stdout);
}

// ---------------------------------------------------------------- 1. search

const README_SIZE_SLICES = [
  '<1800',
  '1800..1999',
  '2000..2099',
  '2100..2199',
  '2200..2299',
  '2300..2399',
  '2400..2599',
  '2600..2999',
  '3000..3999',
  '4000..5999',
  '>=6000',
];
const PAGES_PER_SLICE = 5; // 100 results per page
const CODE_SEARCH_DELAY_MS = 6500; // code search allows 10 requests per minute

async function searchCandidates(log) {
  const repos = new Map(); // full_name -> owner
  for (const size of README_SIZE_SLICES) {
    for (let page = 1; page <= PAGES_PER_SLICE; page++) {
      const q = `"Welcome to your Lovable project" filename:README.md size:${size}`;
      let res;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          res = await gh([
            'api',
            '-X',
            'GET',
            'search/code',
            '-f',
            `q=${q}`,
            '-f',
            'per_page=100',
            '-f',
            `page=${page}`,
          ]);
          break;
        } catch (e) {
          log(`  search retry (${size} p${page}): ${String(e.message).split('\n')[0]}`);
          await sleep(60_000);
        }
      }
      await sleep(CODE_SEARCH_DELAY_MS);
      const items = res?.items ?? [];
      for (const it of items) {
        if (!it.repository.fork) repos.set(it.repository.full_name, it.repository.owner.login);
      }
      log(
        `  size ${size} page ${page}: ${items.length} results, ${repos.size} unique repos so far`,
      );
      if (items.length < 100) break;
    }
  }
  return repos;
}

// ---------------------------------------------------------------- 2-3. filter

const BATCH = 40;

function graphqlQuery(batch) {
  const fields = batch
    .map(
      (
        [owner, name],
        i,
      ) => `r${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {
        nameWithOwner isFork isArchived isPrivate
        defaultBranchRef { target { ... on Commit { oid committedDate } } }
        pkg: object(expression: "HEAD:package.json") { ... on Blob { text } }
      }`,
    )
    .join('\n');
  return `query { ${fields} }`;
}

function usesSupabaseJs(pkgText) {
  if (!pkgText) return false;
  try {
    const pkg = JSON.parse(pkgText);
    return Boolean(
      pkg.dependencies?.['@supabase/supabase-js'] || pkg.devDependencies?.['@supabase/supabase-js'],
    );
  } catch {
    return false;
  }
}

async function checkRepos(names, since, log) {
  const ok = [];
  const funnel = { checked: 0, missing: 0, fork: 0, archived: 0, old: 0, noSupabase: 0 };
  for (let i = 0; i < names.length; i += BATCH) {
    const batch = names.slice(i, i + BATCH).map((n) => n.split('/'));
    let data = {};
    try {
      const res = await gh(['api', 'graphql', '-f', `query=${graphqlQuery(batch)}`]);
      data = res.data ?? {};
    } catch (e) {
      // Partial errors (deleted repos) still return data in stdout; gh exits non-zero.
      try {
        data = JSON.parse(e.stdout ?? '{}').data ?? {};
      } catch {
        log(`  graphql batch failed: ${String(e.message).split('\n')[0]}`);
      }
    }
    for (let j = 0; j < batch.length; j++) {
      funnel.checked++;
      const r = data[`r${j}`];
      if (!r || r.isPrivate) funnel.missing++;
      else if (r.isFork) funnel.fork++;
      else if (r.isArchived) funnel.archived++;
      else if (
        !r.defaultBranchRef?.target?.committedDate ||
        r.defaultBranchRef.target.committedDate < since
      )
        funnel.old++;
      else if (!usesSupabaseJs(r.pkg?.text)) funnel.noSupabase++;
      else
        ok.push({
          fullName: r.nameWithOwner,
          commit: r.defaultBranchRef.target.oid,
          committedDate: r.defaultBranchRef.target.committedDate,
        });
    }
    log(`  checked ${Math.min(i + BATCH, names.length)}/${names.length}: ${ok.length} qualify`);
  }
  return { ok, funnel };
}

// ---------------------------------------------------------------- 4. clone

async function cloneRepo(repo, dir) {
  const env = { ...process.env, GIT_LFS_SKIP_SMUDGE: '1', GIT_TERMINAL_PROMPT: '0' };
  await run(
    'git',
    [
      '-c',
      'core.symlinks=false',
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'protocol.file.allow=never',
      'clone',
      '--depth',
      '1',
      '--no-tags',
      '--single-branch',
      '--quiet',
      `https://github.com/${repo.fullName}.git`,
      dir,
    ],
    { env, timeout: 120_000 },
  );
  rmSync(join(dir, '.git'), { recursive: true, force: true });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const log = (m) => console.error(m);
  const appsDir = join(opts.out, 'apps');
  const mappingPath = join(opts.out, 'repos.private.json');
  mkdirSync(appsDir, { recursive: true });
  if (existsSync(mappingPath)) {
    console.error(`${mappingPath} already exists; delete it (and apps/) to rebuild the corpus.`);
    process.exit(2);
  }

  log('1. Searching GitHub code for Lovable READMEs...');
  const candidates = await searchCandidates(log);

  log('2. One repo per owner, seeded shuffle...');
  const rand = rng(opts.seed);
  const perOwner = new Map();
  for (const name of shuffle([...candidates.keys()].sort(), rand)) {
    const owner = candidates.get(name).toLowerCase();
    if (!perOwner.has(owner)) perOwner.set(owner, name);
  }
  const names = [...perOwner.values()];
  log(`   ${candidates.size} repos from ${names.length} different owners`);

  log('3. Checking forks, last commit date and @supabase/supabase-js...');
  const { ok, funnel } = await checkRepos(names, opts.since, log);
  const chosen = ok.slice(0, opts.target);

  const salt = randomBytes(32).toString('hex');
  const idOf = (fullName) =>
    createHmac('sha256', salt).update(fullName.toLowerCase()).digest('hex').slice(0, 12);

  log(`4. Cloning ${chosen.length} repos...`);
  const cloned = [];
  const failed = [];
  let next = 0;
  async function worker() {
    while (next < chosen.length) {
      const repo = chosen[next++];
      const id = idOf(repo.fullName);
      try {
        await cloneRepo(repo, join(appsDir, id));
        cloned.push({ id, ...repo });
      } catch (e) {
        rmSync(join(appsDir, id), { recursive: true, force: true });
        failed.push({ id, ...repo, error: String(e.message).split('\n')[0] });
      }
      if ((cloned.length + failed.length) % 25 === 0)
        log(`   ${cloned.length + failed.length}/${chosen.length}`);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));

  // The only place where ids can be linked to repo names. Delete this file to unlink them.
  writeFileSync(
    mappingPath,
    JSON.stringify(
      {
        warning:
          'Private: maps anonymous ids to repos. Delete this file to make the results unlinkable.',
        createdAt: new Date().toISOString(),
        salt,
        criteria: {
          readme: 'Welcome to your Lovable project',
          dependency: '@supabase/supabase-js',
          since: opts.since,
          onePerOwner: true,
          seed: opts.seed,
        },
        repos: cloned.sort((a, b) => a.id.localeCompare(b.id)),
        failed,
      },
      null,
      2,
    ),
  );
  // Anonymous funnel stats can live next to the corpus.
  writeFileSync(
    join(opts.out, 'collection-stats.json'),
    JSON.stringify(
      {
        searchedRepos: candidates.size,
        distinctOwners: names.length,
        funnel,
        qualified: ok.length,
        chosen: chosen.length,
        cloned: cloned.length,
        failed: failed.length,
      },
      null,
      2,
    ),
  );
  log(`Done: ${cloned.length} cloned, ${failed.length} failed. Mapping in ${mappingPath}`);
  console.log(readFileSync(join(opts.out, 'collection-stats.json'), 'utf8'));
}

await main();
