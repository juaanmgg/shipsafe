import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { Command, CommanderError, Option } from 'commander';
import { TOOL_NAME, VERSION } from './meta.js';

export const LANGS = ['en', 'es'] as const;
export type Lang = (typeof LANGS)[number];

export interface CliOptions {
  path: string;
  json: boolean;
  lang: Lang;
}

export interface Io {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export const EXIT_OK = 0;
export const EXIT_FINDINGS = 1;
export const EXIT_USAGE = 2;

const defaultIo: Io = {
  stdout: (t) => process.stdout.write(t),
  stderr: (t) => process.stderr.write(t),
};

/** Parses CLI arguments (without the node/script prefix). Throws CommanderError on bad input. */
export function parseArgs(args: string[], io: Io = defaultIo): CliOptions {
  const program = new Command()
    .name(TOOL_NAME)
    .description('Scan your own project folder for common security mistakes in AI-built apps.')
    .version(VERSION)
    .argument('[path]', 'project folder to scan', '.')
    .option('--json', 'output results as JSON', false)
    .addOption(new Option('--lang <lang>', 'language for the report').choices(LANGS).default('en'))
    .exitOverride()
    .configureOutput({ writeOut: io.stdout, writeErr: io.stderr });

  program.parse(args, { from: 'user' });
  const opts = program.opts<{ json: boolean; lang: Lang }>();
  const [path = '.'] = program.args;
  return { path, json: opts.json, lang: opts.lang };
}

function validatePath(path: string): string {
  const abs = resolve(path);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) {
    throw new Error(`"${path}" is not a folder.`);
  }
  return abs;
}

/** Runs the CLI and returns the process exit code. */
export async function run(args: string[], io: Io = defaultIo): Promise<number> {
  let options: CliOptions;
  try {
    options = parseArgs(args, io);
    validatePath(options.path);
  } catch (err) {
    if (err instanceof CommanderError) {
      // --help and --version exit with code 0 through exitOverride.
      return err.exitCode === 0 ? EXIT_OK : EXIT_USAGE;
    }
    io.stderr(`${TOOL_NAME}: ${(err as Error).message}\n`);
    return EXIT_USAGE;
  }

  // Scanner is wired in a later step.
  io.stdout(`${TOOL_NAME} v${VERSION}: nothing to scan yet (${options.path})\n`);
  return EXIT_OK;
}
