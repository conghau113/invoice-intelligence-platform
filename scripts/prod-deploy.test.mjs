// Behaviour of infra/prod/scripts/deploy.sh and infra/prod/backup/{backup,restore}.sh (T7.5).
// The real scripts run against a real git repository (a bare "origin" and a server clone) and
// real age encryption; only `docker` is a stub (__fixtures__/docker-stub/docker) that records each
// call and can be told to fail. The full stack was rehearsed by hand (docs/learning/T7.5-*.md);
// these tests pin the control flow: what runs, in which order, and what happens on each failure.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

const ROOT = join(import.meta.dirname, '..');
const STUB = join(import.meta.dirname, '__fixtures__', 'docker-stub');
const TMP = join(import.meta.dirname, '.test-tmp');
const GIT = '/usr/bin/git';
const AGE = '/usr/bin/age';
const AGE_KEYGEN = '/usr/bin/age-keygen';

mkdirSync(TMP, { recursive: true });
const made = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
function tempDir(prefix) {
  const dir = mkdtempSync(join(TMP, prefix));
  made.push(dir);
  return dir;
}

const git = (cwd, ...args) =>
  execFileSync(
    GIT,
    [
      '-c',
      'user.name=test',
      '-c',
      'user.email=test@invalid',
      '-c',
      'init.defaultBranch=main',
      ...args,
    ],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();

// A production tree with the real scripts, as far as the scripts under test need it.
function copyProdScripts(prod) {
  mkdirSync(join(prod, 'scripts'), { recursive: true });
  mkdirSync(join(prod, 'backup'), { recursive: true });
  for (const f of ['scripts/deploy.sh', 'scripts/lib.sh', 'backup/backup.sh', 'backup/restore.sh'])
    copyFileSync(join(ROOT, 'infra', 'prod', f), join(prod, f));
  writeFileSync(join(prod, 'compose.prod.yaml'), 'name: test\n');
}

// origin (bare) with `count` commits on main, and a clone of it standing for the server.
function deployFixture(count = 3) {
  const dir = tempDir('deploy-');
  git(dir, 'init', '-q', '--bare', 'origin.git');
  git(dir, 'init', '-q', 'work');
  const work = join(dir, 'work');
  copyProdScripts(join(work, 'infra', 'prod'));
  const shas = [];
  for (let i = 0; i < count; i += 1) {
    writeFileSync(join(work, 'release.txt'), `release ${i}\n`);
    git(work, 'add', '-A');
    git(work, 'commit', '-q', '-m', `release ${i}`);
    shas.push(git(work, 'rev-parse', 'HEAD'));
  }
  git(work, 'push', '-q', join(dir, 'origin.git'), 'HEAD:main');
  git(dir, 'clone', '-q', join(dir, 'origin.git'), 'server');
  const server = join(dir, 'server');
  return { dir, server, shas, state: join(server, 'infra', 'prod', '.deploy') };
}

function run(script, args, { log, env = {}, input } = {}) {
  const r = spawnSync(script, args, {
    encoding: 'utf8',
    input,
    env: { PATH: `${STUB}:/usr/bin:/bin`, STUB_LOG: log, LOCK_WAIT: '5', ...env },
  });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  return { code: r.status, out: r.stdout, err: r.stderr, calls };
}

function deploy(f, args, env = {}) {
  const log = join(f.dir, `docker-${Math.random().toString(36).slice(2)}.log`);
  return run(join(f.server, 'infra', 'prod', 'scripts', 'deploy.sh'), args, { log, env });
}
const head = (f) => git(f.server, 'rev-parse', 'HEAD');
const current = (f) => readFileSync(join(f.state, 'current'), 'utf8').trim();
const previous = (f) => readFileSync(join(f.state, 'previous'), 'utf8').trim();
const kinds = (calls) =>
  calls.map((c) => {
    const tag = c.split(' ')[0].replace('IMAGE_TAG=sha-', '').slice(0, 7);
    if (c.includes(' pull ')) return `pull ${tag}`;
    if (c.includes(' run --rm migrate')) return `migrate ${tag}`;
    if (c.includes(' up ') && c.endsWith(' ai')) return `up-ai ${tag}`;
    if (c.includes(' up ')) return `up ${tag}`;
    return c;
  });
const short = (sha) => sha.slice(0, 7);

test('deploy: first deploy pulls, migrates on its own, then starts AI before the rest', () => {
  const f = deployFixture();
  const [, , c] = f.shas;
  const r = deploy(f, ['deploy', c]);
  assert.equal(r.code, 0, r.err);
  const t = short(c);
  assert.deepEqual(kinds(r.calls), [`pull ${t}`, `migrate ${t}`, `up-ai ${t}`, `up ${t}`]);
  assert.equal(current(f), c);
  assert.equal(head(f), c);
});

test('deploy (negative): a commit that is not on main runs nothing', () => {
  const f = deployFixture();
  const r = deploy(f, ['deploy', 'a'.repeat(40)]);
  assert.equal(r.code, 1);
  assert.match(r.err, /is not one of the last 20 commits of origin\/main/);
  assert.deepEqual(r.calls, []);
});

test('deploy (negative): an old commit of main, outside the last 20, is refused', () => {
  const f = deployFixture(22);
  const r = deploy(f, ['deploy', f.shas[0]]);
  assert.equal(r.code, 1);
  assert.deepEqual(r.calls, []);
  assert.equal(deploy(f, ['deploy', f.shas[2]]).code, 0); // the 20th newest is fine
});

test('deploy (negative): a failed migration leaves the running version and its tree', () => {
  const f = deployFixture();
  const [, b, c] = f.shas;
  assert.equal(deploy(f, ['deploy', b]).code, 0);
  const r = deploy(f, ['deploy', c], { STUB_FAIL: 'run --rm migrate' });
  assert.equal(r.code, 1);
  assert.match(r.out, /migration failed: the running version was not touched/);
  assert.deepEqual(kinds(r.calls), [`pull ${short(c)}`, `migrate ${short(c)}`]);
  assert.equal(current(f), b);
  assert.equal(head(f), b);
});

test('deploy (negative): a failed pull puts the tree back on the running version', () => {
  const f = deployFixture();
  const [, b, c] = f.shas;
  assert.equal(deploy(f, ['deploy', b]).code, 0);
  const r = deploy(f, ['deploy', c], { STUB_FAIL: ' pull ' });
  assert.equal(r.code, 1);
  assert.deepEqual(kinds(r.calls), [`pull ${short(c)}`]);
  assert.equal(head(f), b);
  assert.equal(current(f), b);
});

test('deploy (negative): a version that does not become healthy is replaced by the previous one', () => {
  const f = deployFixture();
  const [, b, c] = f.shas;
  assert.equal(deploy(f, ['deploy', b]).code, 0);
  const r = deploy(f, ['deploy', c], { STUB_FAIL: `IMAGE_TAG=sha-${c} .* up .*--remove-orphans` });
  assert.equal(r.code, 1);
  const [tc, tb] = [short(c), short(b)];
  assert.deepEqual(kinds(r.calls), [
    `pull ${tc}`,
    `migrate ${tc}`,
    `up-ai ${tc}`,
    `up ${tc}`,
    `up-ai ${tb}`,
    `up ${tb}`,
  ]);
  assert.equal(current(f), b);
  assert.equal(head(f), b);
});

test('deploy: the same version again runs no migration, only makes sure it is up', () => {
  const f = deployFixture();
  const c = f.shas[2];
  assert.equal(deploy(f, ['deploy', c]).code, 0);
  const r = deploy(f, ['deploy', c]);
  assert.equal(r.code, 0);
  assert.deepEqual(kinds(r.calls), [`up-ai ${short(c)}`, `up ${short(c)}`]);
});

test('rollback: swaps current and previous, without a migration; a second one goes forward', () => {
  const f = deployFixture();
  const [, b, c] = f.shas;
  assert.equal(deploy(f, ['deploy', b]).code, 0);
  assert.equal(deploy(f, ['deploy', c]).code, 0);
  const r = deploy(f, ['rollback']);
  assert.equal(r.code, 0, r.err);
  assert.ok(!kinds(r.calls).some((k) => k.startsWith('migrate')));
  assert.deepEqual([current(f), previous(f), head(f)], [b, c, b]);
  assert.equal(deploy(f, ['rollback']).code, 0);
  assert.deepEqual([current(f), previous(f), head(f)], [c, b, c]);
});

test('rollback (negative): nothing recorded, nothing done', () => {
  const f = deployFixture();
  const r = deploy(f, ['rollback']);
  assert.equal(r.code, 1);
  assert.match(r.err, /no previous version recorded/);
  assert.deepEqual(r.calls, []);
});

test('deploy (negative): a second deploy waits for the lock, then gives up', async () => {
  const f = deployFixture();
  mkdirSync(f.state, { recursive: true });
  const holder = spawn('/usr/bin/flock', [join(f.state, 'lock'), '/bin/sleep', '10']);
  try {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const r = deploy(f, ['deploy', f.shas[2]], { LOCK_WAIT: '1' });
    assert.equal(r.code, 75);
    assert.match(r.err, /busy/);
    assert.deepEqual(r.calls, []);
  } finally {
    holder.kill();
  }
});

// backup.sh and restore.sh in a copied production tree, with a fresh age key per test.
function backupFixture() {
  const dir = tempDir('backup-');
  const prod = join(dir, 'prod');
  copyProdScripts(prod);
  execFileSync(AGE_KEYGEN, ['-o', join(dir, 'key.txt')], { stdio: 'ignore' });
  writeFileSync(
    join(dir, 'recipients.txt'),
    execFileSync(AGE_KEYGEN, ['-y', join(dir, 'key.txt')], { encoding: 'utf8' }),
  );
  writeFileSync(join(prod, 'backup', 'recipients.txt'), '# no key yet\n');
  return {
    dir,
    prod,
    env: {
      STUB_COUNTS: join(STUB, 'counts.tsv'),
      STUB_FILES: join(STUB, 'files'),
      STUB_RESTORED: join(dir, 'restored.dump'),
      IMAGE_TAG: 'sha-test',
    },
  };
}
const logIn = (f) => join(f.dir, `docker-${Math.random().toString(36).slice(2)}.log`);

function backup(f, env = {}) {
  const log = logIn(f);
  const r = spawnSync(join(f.prod, 'backup', 'backup.sh'), [], {
    env: { PATH: `${STUB}:/usr/bin:/bin`, STUB_LOG: log, ...f.env, ...env },
  });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  return { code: r.status, out: r.stdout, err: r.stderr.toString(), calls };
}
function restore(f, archive, key, env = {}) {
  return run(join(f.prod, 'backup', 'restore.sh'), [archive, key], {
    log: logIn(f),
    env: { ...f.env, ...env },
  });
}
function makeBackup(f) {
  const r = backup(f, { AGE_RECIPIENTS_FILE: join(f.dir, 'recipients.txt') });
  assert.equal(r.code, 0, r.err);
  const file = join(f.dir, 'backup.tar.gz.age');
  writeFileSync(file, r.out);
  return file;
}

test('backup (negative): no public key means no dump and no output', () => {
  const f = backupFixture();
  const r = backup(f);
  assert.equal(r.code, 1);
  assert.match(r.err, /no usable age public key/);
  assert.deepEqual(r.calls, []);
  assert.equal(r.out.length, 0);
});

test('backup: stdout is age ciphertext holding the dump, the counts and the files', () => {
  const f = backupFixture();
  const file = makeBackup(f);
  const bytes = readFileSync(file);
  assert.equal(bytes.subarray(0, 21).toString(), 'age-encryption.org/v1');
  assert.ok(!bytes.includes('PGDMP-stub-dump'), 'the dump must not be readable in the output');
  const out = join(f.dir, 'plain');
  mkdirSync(out);
  const plain = execFileSync(AGE, ['--decrypt', '--identity', join(f.dir, 'key.txt'), file]);
  execFileSync('/usr/bin/tar', ['-C', out, '-xzf', '-'], { input: plain });
  assert.equal(readFileSync(join(out, 'invoice.dump'), 'utf8'), 'PGDMP-stub-dump');
  assert.equal(
    readFileSync(join(out, 'counts.tsv'), 'utf8'),
    readFileSync(join(STUB, 'counts.tsv'), 'utf8'),
  );
  assert.match(readFileSync(join(out, 'manifest.txt'), 'utf8'), /^[0-9a-f]{64} {2}invoice\.dump$/m);
});

test('restore: decrypts, checks, creates the role as owner, restores in one transaction', () => {
  const f = backupFixture();
  const file = makeBackup(f);
  const r = restore(f, file, join(f.dir, 'key.txt'));
  assert.equal(r.code, 0, r.err);
  assert.equal(readFileSync(f.env.STUB_RESTORED, 'utf8'), 'PGDMP-stub-dump');
  const joined = r.calls.join('\n');
  assert.match(joined, /SET ROLE invoice_owner/);
  assert.match(joined, /pg_restore -U postgres -d invoice --single-transaction --exit-on-error/);
  assert.match(joined, /--entrypoint tar demo-import -C \/data -xf -/);
  assert.match(r.err, /2 tables, counts match/);
});

test('restore (negative): wrong key, changed dump, non-empty database, different counts', () => {
  const f = backupFixture();
  const file = makeBackup(f);

  execFileSync(AGE_KEYGEN, ['-o', join(f.dir, 'other.txt')], { stdio: 'ignore' });
  const wrongKey = restore(f, file, join(f.dir, 'other.txt'));
  assert.notEqual(wrongKey.code, 0);
  assert.deepEqual(wrongKey.calls, []);

  // Same archive with one byte added to the dump, re-encrypted: the manifest no longer matches.
  const dir = join(f.dir, 'tampered');
  mkdirSync(dir);
  const plain = execFileSync(AGE, ['--decrypt', '--identity', join(f.dir, 'key.txt'), file]);
  execFileSync('/usr/bin/tar', ['-C', dir, '-xzf', '-'], { input: plain });
  writeFileSync(join(dir, 'invoice.dump'), 'PGDMP-stub-dump!');
  const tar = execFileSync('/usr/bin/tar', [
    '-C',
    dir,
    '-czf',
    '-',
    'manifest.txt',
    'counts.tsv',
    'invoice.dump',
    'files.tar',
  ]);
  const tampered = join(f.dir, 'tampered.age');
  writeFileSync(
    tampered,
    execFileSync(AGE, ['--encrypt', '--recipients-file', join(f.dir, 'recipients.txt')], {
      input: tar,
    }),
  );
  const changed = restore(f, tampered, join(f.dir, 'key.txt'));
  assert.equal(changed.code, 1);
  assert.match(changed.out + changed.err, /invoice\.dump: FAILED/);
  assert.deepEqual(changed.calls, []);

  const notEmpty = restore(f, file, join(f.dir, 'key.txt'), { STUB_TABLES: '16' });
  assert.equal(notEmpty.code, 1);
  assert.match(notEmpty.err, /already has 16 tables/);
  assert.ok(!notEmpty.calls.some((c) => c.includes('pg_restore')));

  const counts = restore(f, file, join(f.dir, 'key.txt'), {
    STUB_COUNTS_AFTER: join(STUB, 'counts-short.tsv'),
  });
  assert.equal(counts.code, 1);
  assert.match(counts.err, /row counts differ/);
  assert.ok(!counts.calls.some((c) => c.includes('demo-import')), 'files are not unpacked');
});
