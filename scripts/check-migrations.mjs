// Gate: migrations follow expand/contract (T7.5, docs/setup/ORACLE.md §7).
//
// The deploy runs the new migrations while the old app version is still serving, and a rollback
// starts the old version again on the new schema (there are no down migrations). So a migration
// must leave the schema usable by the code one release back: it may add (tables, nullable
// columns, columns with a default, indexes, permissive policies, enum values) and backfill
// (UPDATE), but not take away, rename, tighten or change what that code reads or writes.
//
// A statement that does ("contract") is allowed only with a comment of its own, on the line(s)
// right before it or inside it:
//   -- contract: <why it is safe now, e.g. "no code reads invoices.old_name since 0021">
// One marker covers one statement, not the whole file.
//
// Statements on a table created in the same file or in the file right before it are not
// checked: no running code knows that table yet. The repository's habit is the table in one file
// and its RLS in the next (0015 chunks, 0016 chunks_rls). A table created further back may already
// be in use, so it needs a marker even within one release (the gate cannot see release
// boundaries), e.g. "-- contract: chunks is new in 0015, same release".
//
// The gate is a safety net, not a proof: it reads SQL text, not meaning. Reviewers still check
// that a marked step is really safe. Migrations up to BASELINE were written before the rule and
// deployed together with their code.
import fs from 'node:fs';
import path from 'node:path';
import { isMain, parseRoot, report } from './lib/repo-check.mjs';

export const BASELINE = 18;
const FILE = /^(\d{4})_.+\.sql$/;
// [ \t] and not \s: an empty marker must not borrow the next line as its reason.
const MARKER = /^--[ \t]*contract:[ \t]*\S/;

// Each test gets one clause in normalised form: one space between words, upper case, padded
// with a space at both ends. Plain substring tests rather than one large regular expression.
const RULES = [
  ['DROP COLUMN', (c) => c.includes(' DROP COLUMN ')],
  ['DROP TABLE', (c) => c.startsWith(' DROP TABLE ')],
  ['DROP VIEW', (c) => c.startsWith(' DROP VIEW ') || c.startsWith(' DROP MATERIALIZED VIEW ')],
  ['CREATE OR REPLACE VIEW', (c) => c.startsWith(' CREATE OR REPLACE VIEW ')],
  ['DROP FUNCTION/TYPE/SCHEMA', (c) => /^ DROP (FUNCTION|TYPE|SCHEMA|DOMAIN) /.test(c)],
  ['CREATE OR REPLACE FUNCTION', (c) => c.startsWith(' CREATE OR REPLACE FUNCTION ')],
  ['RENAME', (c) => c.includes(' RENAME ')],
  ['ALTER COLUMN ... TYPE', (c) => c.includes(' ALTER COLUMN ') && c.includes(' TYPE ')],
  ['SET NOT NULL', (c) => c.includes(' SET NOT NULL ')],
  ['DROP DEFAULT', (c) => c.includes(' DROP DEFAULT ')],
  [
    // Old code inserting without the new column would fail.
    'ADD COLUMN ... NOT NULL without DEFAULT',
    (c) => c.includes(' ADD COLUMN ') && c.includes(' NOT NULL ') && !c.includes(' DEFAULT '),
  ],
  // Tightening: rows the old code writes may now be refused.
  ['ADD CONSTRAINT', (c) => c.includes(' ADD CONSTRAINT ')],
  ['CREATE UNIQUE INDEX', (c) => c.startsWith(' CREATE UNIQUE INDEX ')],
  // Access: the old code may lose rows or privileges it relies on.
  ['ROW LEVEL SECURITY on an existing table', (c) => c.includes(' ROW LEVEL SECURITY ')],
  ['ALTER/DROP POLICY', (c) => /^ (ALTER|DROP) POLICY /.test(c)],
  ['RESTRICTIVE POLICY', (c) => c.startsWith(' CREATE POLICY ') && c.includes(' AS RESTRICTIVE ')],
  ['REVOKE', (c) => c.startsWith(' REVOKE ')],
  // Data the old code may still read.
  ['DELETE/TRUNCATE', (c) => c.startsWith(' DELETE FROM ') || c.startsWith(' TRUNCATE ')],
];

// The token that starts at `i` when it is a comment, a quoted string or a dollar-quoted body:
// where it ends, and the comment text if it is a line comment. null for any other character.
function token(sql, i) {
  const two = sql.slice(i, i + 2);
  const until = (needle, from, extra) => {
    const at = sql.indexOf(needle, from);
    return at === -1 ? sql.length : at + extra;
  };
  if (two === '--') {
    const stop = until('\n', i, 0);
    return { end: stop, comment: sql.slice(i, stop).trim() };
  }
  if (two === '/*') return { end: until('*/', i + 2, 2), comment: null };
  const ch = sql[i];
  if (ch === "'" || ch === '"') return { end: until(ch, i + 1, 1), comment: null, keep: true };
  if (ch !== '$') return null;
  const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(i, i + 64));
  if (tag === null) return null;
  return { end: until(tag[0], i + tag[0].length, tag[0].length), comment: null, keep: true };
}

/**
 * Splits SQL into statements at `;`, except inside quotes ('...', "...") and dollar-quoted
 * bodies ($$...$$, $tag$...$tag$, as in DO blocks). Comments are taken out of the text and kept
 * with the statement they precede or sit in.
 */
export function statements(sql) {
  const out = [];
  let current = { text: '', comments: [] };
  let i = 0;
  while (i < sql.length) {
    const t = token(sql, i);
    if (t !== null) {
      if (t.comment) current.comments.push(t.comment);
      current.text += t.keep ? sql.slice(i, t.end) : ' ';
      i = t.end;
    } else if (sql[i] === ';') {
      out.push(current);
      current = { text: '', comments: [] };
      i += 1;
    } else {
      current.text += sql[i];
      i += 1;
    }
  }
  out.push(current);
  return out
    .filter((s) => s.text.trim() !== '')
    .map((s) => ({
      text: ` ${s.text.replace(/\s+/g, ' ').trim().toUpperCase()} `,
      marked: s.comments.some((c) => MARKER.test(c)),
    }));
}

// ALTER TABLE t ADD COLUMN a ..., ADD COLUMN b ...: each action is its own clause, so a DEFAULT
// in one clause does not excuse a NOT NULL in another. Commas inside parentheses stay.
export function clauses(stmt) {
  const m = /^ ALTER TABLE (?:IF EXISTS )?(?:ONLY )?\S+ /.exec(stmt);
  if (m === null) return [stmt];
  const body = stmt.slice(m[0].length);
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === '(') depth += 1;
    else if (body[i] === ')') depth -= 1;
    else if (body[i] === ',' && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts.map((p) => `${m[0]}${p.trim()} `);
}

const NAME = String.raw`((?:"[^"]+"|[A-Z_][A-Z0-9_$]*)(?:\.(?:"[^"]+"|[A-Z_][A-Z0-9_$]*))?)`;
const CREATED = new RegExp(`^ CREATE TABLE (?:IF NOT EXISTS )?${NAME}`);
const TARGETS = [
  new RegExp(`^ ALTER TABLE (?:IF EXISTS )?(?:ONLY )?${NAME}`),
  new RegExp(`^ CREATE (?:UNIQUE )?INDEX .*? ON (?:ONLY )?${NAME}`),
  new RegExp(`^ (?:CREATE|ALTER|DROP) POLICY .*? ON ${NAME}`),
];
const bare = (name) => name.replaceAll('"', '').replace(/^PUBLIC\./, '');

function target(stmt) {
  for (const re of TARGETS) {
    const m = re.exec(stmt);
    if (m !== null) return bare(m[1]);
  }
  return null;
}

/** Returns the problems of one migration file: [] when every contract statement is marked. */
export function createdTables(sql) {
  const created = new Set();
  for (const s of statements(sql)) {
    const m = CREATED.exec(s.text);
    if (m !== null) created.add(bare(m[1]));
  }
  return created;
}

/**
 * Returns the problems of one migration file: [] when every contract statement is marked.
 * `newTables`: tables created by the file right before this one.
 */
export function checkMigration(name, sql, newTables = new Set()) {
  const list = statements(sql);
  const created = new Set([...newTables, ...createdTables(sql)]);
  const errors = [];
  list.forEach((s, index) => {
    if (s.marked) return;
    const t = target(s.text);
    if (t !== null && created.has(t)) return;
    const found = new Set();
    for (const c of clauses(s.text)) for (const [rule, test] of RULES) if (test(c)) found.add(rule);
    if (found.size === 0) return;
    errors.push(
      `${name}: ${[...found].join(', ')} (statement ${index + 1}) breaks the running (or` +
        ' rolled-back) version; split it into expand now and contract in a later release, or' +
        ' put "-- contract: <reason>" right before it',
    );
  });
  return errors;
}

export function run(root) {
  const dir = path.join(root, 'apps', 'api', 'drizzle');
  if (!fs.existsSync(dir)) return ['apps/api/drizzle is missing'];
  const errors = [];
  let previous = new Set();
  for (const name of fs.readdirSync(dir).sort()) {
    const m = FILE.exec(name);
    if (m === null) continue;
    const sql = fs.readFileSync(path.join(dir, name), 'utf8');
    if (Number(m[1]) > BASELINE) errors.push(...checkMigration(name, sql, previous));
    previous = createdTables(sql);
  }
  return errors;
}

if (isMain(import.meta.url)) process.exit(report('check:migrations', run(parseRoot(process.argv))));
