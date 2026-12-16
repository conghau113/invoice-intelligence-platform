#!/usr/bin/env node
// Writes the web's tokens.css from the token files, or with --check fails if it is stale.
//   node build.mjs [--check] [--tokens <dir>] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from './src/generate.mjs';
import { TokenError } from './src/resolve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');

function parseArgs(argv) {
  const args = {
    check: false,
    tokens: join(here, 'tokens'),
    out: join(repo, 'apps/web/src/styles/tokens.css'),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') args.check = true;
    else if (a === '--tokens' || a === '--out') {
      const value = argv[++i];
      if (!value) throw new TokenError(`${a} needs a path`);
      args[a.slice(2)] = resolve(value);
    } else throw new TokenError(`unknown argument ${a}`);
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const css = generate(args.tokens);
  const shown = relative(process.cwd(), args.out) || args.out;
  if (args.check) {
    let current = null;
    try {
      current = readFileSync(args.out, 'utf8');
    } catch {
      // missing file: reported as drift below
    }
    if (current !== css) {
      console.error(`DRIFT: ${shown} is stale or was edited by hand. Run: pnpm tokens:build`);
      process.exit(1);
    }
    console.log(`OK   tokens: ${shown} matches the token files`);
    return;
  }
  writeFileSync(args.out, css);
  console.log(`wrote ${shown}`);
}

try {
  main();
} catch (err) {
  if (!(err instanceof TokenError)) throw err;
  console.error(`design-tokens: ${err.message}`);
  process.exit(1);
}
