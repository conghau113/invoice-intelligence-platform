// Tests for the production demo tooling in infra/prod (T4.7): the realm builder and the
// pre-processed data snapshot. They run the real functions and the real CLI.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildProdRealm,
  DEV_REALM,
  isUpToDate,
  PROD_REALM,
} from '../infra/prod/keycloak/build-realm.mjs';
import { fileFor, verifySnapshot } from '../infra/prod/scripts/demo-snapshot.mjs';

const ROOT = join(import.meta.dirname, '..');
const FIXTURES = join(import.meta.dirname, '__fixtures__', 'demo-snapshot');
const ACME = '00000000-0000-4000-8000-0000000000a1';
const FILE = '0f0f0f0f-0000-4000-8000-000000000001';

const devText = readFileSync(DEV_REALM, 'utf8');
const prod = buildProdRealm(JSON.parse(devText));

test('production realm: dev-only client, URLs and password are gone', () => {
  const text = JSON.stringify(prod);
  assert.deepEqual(
    prod.clients.map((c) => c.clientId),
    ['web', 'api'],
  );
  assert.equal(text.includes('localhost'), false);
  assert.equal(text.includes('demo-dev-only'), false);
  const web = prod.clients.find((c) => c.clientId === 'web');
  assert.deepEqual(web.redirectUris, ['https://${DEMO_HOST}/api/auth/callback/keycloak']);
  for (const user of prod.users) {
    assert.deepEqual(
      user.credentials.map((c) => c.value),
      ['${DEMO_USER_PASSWORD}'],
    );
  }
});

test('production realm: shared demo accounts cannot manage their own account', () => {
  const role = prod.roles.realm.find((r) => r.name === prod.defaultRole.name);
  assert.deepEqual(role.composites.client, { account: ['view-profile'] });
  assert.equal(JSON.stringify(prod).includes('manage-account'), false);
  // Application-initiated actions (kc_action=UPDATE_PASSWORD...) need no account role: every
  // action that changes the account is declared and disabled.
  for (const alias of ['UPDATE_PASSWORD', 'UPDATE_PROFILE', 'CONFIGURE_TOTP', 'delete_account']) {
    const action = prod.requiredActions.find((a) => a.alias === alias);
    assert.equal(action?.enabled, false, alias);
  }
  assert.equal(
    prod.requiredActions.some((a) => a.enabled !== false),
    false,
  );
  // Realm roles of the app are kept.
  for (const name of ['tenant_admin', 'accountant', 'viewer']) {
    assert.ok(
      prod.roles.realm.some((r) => r.name === name),
      name,
    );
  }
});

test('production realm: the dev realm object is not modified', () => {
  const dev = JSON.parse(devText);
  buildProdRealm(dev);
  assert.deepEqual(dev, JSON.parse(devText));
});

test('production realm: the committed file is up to date, and a changed one is caught', () => {
  const committed = readFileSync(PROD_REALM, 'utf8');
  assert.equal(isUpToDate(devText, committed), true);
  assert.equal(isUpToDate(devText, committed.replace('view-profile', 'manage-account')), false);
  const cli = spawnSync(
    process.execPath,
    [join(ROOT, 'infra/prod/keycloak/build-realm.mjs'), '--check'],
    {
      encoding: 'utf8',
    },
  );
  assert.equal(cli.status, 0, cli.stderr);
});

test('snapshot: storage keys outside tenant/<uuid>/<uuid> are refused', () => {
  const root = join(FIXTURES, 'ok', 'files');
  assert.equal(fileFor(root, `tenant/${ACME}/${FILE}`, ACME), join(root, 'tenant', ACME, FILE));
  for (const bad of [
    `tenant/${ACME}/../../etc/passwd`,
    `tenant/${ACME}/${FILE}/x`,
    `/tenant/${ACME}/${FILE}`,
    `tenant/${ACME}/name.pdf`,
    '',
  ]) {
    assert.throws(() => fileFor(root, bad, ACME), /unexpected storage key/, bad);
  }
  const other = '00000000-0000-4000-8000-0000000000a2';
  assert.throws(() => fileFor(root, `tenant/${ACME}/${FILE}`, other), /another tenant/);
});

test('snapshot: a valid snapshot verifies and yields its files', async () => {
  const { files } = await verifySnapshot(join(FIXTURES, 'ok'));
  assert.equal(files.length, 1);
  assert.equal(files[0].key, `tenant/${ACME}/${FILE}`);
  assert.equal(files[0].bytes.toString(), 'SAMPLE - SYNTHETIC DATA\n');
});

test('snapshot: a file changed after export is refused before anything is written', async () => {
  await assert.rejects(verifySnapshot(join(FIXTURES, 'bad-hash')), /hash mismatch/);
});

test('snapshot: rows of a tenant that is not a demo tenant are refused', async () => {
  await assert.rejects(verifySnapshot(join(FIXTURES, 'foreign-tenant')), /not a demo tenant/);
});

test('snapshot: Q&A chunks travel with the snapshot, and a chunk of another tenant is refused', async () => {
  await assert.rejects(
    verifySnapshot(join(FIXTURES, 'foreign-tenant-chunk')),
    /chunks row of a tenant that is not a demo tenant/,
  );
});

test('snapshot: a table the importer does not know is refused', async () => {
  await assert.rejects(verifySnapshot(join(FIXTURES, 'unknown-table')), /unknown table/);
});

// ssh-gate.sh (T7.5): the real script, reached through a symlink in a fixture tree whose
// deploy.sh, idle-check.sh and backup.sh only print their arguments.
const GATE = join(
  import.meta.dirname,
  '__fixtures__',
  'ssh-gate',
  'prod',
  'scripts',
  'ssh-gate.sh',
);
function gate(request) {
  const env = { PATH: '/usr/bin:/bin' };
  if (request !== undefined) env.SSH_ORIGINAL_COMMAND = request;
  const r = spawnSync('/bin/bash', [GATE], { encoding: 'utf8', env });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const SHA = 'a'.repeat(40);

test('ssh-gate: the allowed commands reach their script with checked arguments', () => {
  assert.deepEqual(gate(`deploy ${SHA}`), {
    code: 0,
    out: `STUB scripts/deploy.sh deploy ${SHA}\n`,
    err: '',
  });
  assert.equal(gate('rollback').out, 'STUB scripts/deploy.sh rollback\n');
  assert.equal(gate('status').out, 'STUB scripts/deploy.sh status\n');
  assert.equal(gate('backup').out, 'STUB backup/backup.sh \n');
  assert.equal(gate('idle-check').out, 'STUB scripts/idle-check.sh \n');
});

test('ssh-gate (negative): anything else is refused and runs nothing', () => {
  for (const request of [
    undefined,
    '',
    'bash',
    `deploy ${SHA.slice(1)}`,
    `deploy ${SHA.toUpperCase()}`,
    `deploy ${SHA} extra`,
    `deploy ${SHA}; id`,
    `deploy ${SHA}\nid`,
    'deploy $(id)',
    'status; id',
    ' rollback',
    'backup | sh',
  ]) {
    const r = gate(request);
    assert.equal(r.code, 126, JSON.stringify(request));
    assert.equal(r.out, '', JSON.stringify(request));
    assert.equal(r.err, 'ssh-gate: command refused\n');
  }
});

// idle-check.sh (T7.5) on fixture /proc files. "high": 25% RAM in use; "low": 10%. CPU counters
// go from (busy 200 / all 1000) in "high" to (300 / 2000) in "low": 10% busy in between.
const IDLE = join(ROOT, 'infra', 'prod', 'scripts', 'idle-check.sh');
const PROC = join(import.meta.dirname, '__fixtures__', 'idle-check');
const TMP = join(import.meta.dirname, '.test-tmp');
function idle(proc, state) {
  const env = { PATH: '/usr/bin:/bin', PROC_DIR: join(PROC, proc), STATE_DIR: state };
  const r = spawnSync(IDLE, [], { encoding: 'utf8', env });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test('idle-check: memory above the line passes, CPU average starts at the second run', () => {
  mkdirSync(TMP, { recursive: true });
  const state = mkdtempSync(join(TMP, 'idle-'));
  try {
    const first = idle('high', state);
    assert.equal(first.code, 0, first.err);
    assert.match(first.out, /^ram: 25% in use \(minimum 22%\)$/m);
    assert.match(first.out, /first sample stored/);
    const second = idle('low', state);
    assert.match(second.out, /^cpu: 10% average over the last 1 run\(s\) \(WARN under 20%/m);
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
});

test('idle-check (negative): memory under 22% fails', () => {
  mkdirSync(TMP, { recursive: true });
  const state = mkdtempSync(join(TMP, 'idle-'));
  try {
    const r = idle('low', state);
    assert.equal(r.code, 1);
    assert.match(r.err, /FAIL memory 10% < 22%/);
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
});

// The server runs these by path (ssh-gate.sh execs them; the runbook calls them directly), so a
// file committed without its executable bit breaks the deploy (found in the T7.5 rehearsal).
// Each is started the way the server starts it, with no arguments: a usage or config error is
// fine, "permission denied" is not.
test('prod scripts: every script the server runs by path can be executed', () => {
  mkdirSync(TMP, { recursive: true });
  const state = mkdtempSync(join(TMP, 'exec-'));
  for (const script of [
    'infra/prod/scripts/deploy.sh',
    'infra/prod/scripts/ssh-gate.sh',
    'infra/prod/scripts/idle-check.sh',
    'infra/prod/backup/backup.sh',
    'infra/prod/backup/restore.sh',
  ]) {
    const r = spawnSync(join(ROOT, script), [], {
      encoding: 'utf8',
      env: { PATH: '/usr/bin:/bin', STATE_DIR: state, PROC_DIR: join(PROC, 'high') },
      input: '',
    });
    // Starting a file without the executable bit fails in spawn itself (EACCES).
    assert.equal(r.error, undefined, `${script}: ${r.error?.message}`);
    assert.equal(typeof r.status, 'number', script);
  }
  rmSync(state, { recursive: true, force: true });
});
