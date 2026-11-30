import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What the demo tenants hold (T7.7): which synthetic files go to which tenant and how far each one
 * is taken through the pipeline. The public demo shows this data read-only (ADR 0018), so it is
 * produced by the real pipeline on the developer's machine and copied over as a snapshot
 * (infra/prod/README.md, "Dữ liệu demo").
 *
 * Files come from the frozen eval set (never the `injection-*` ones). Invoice numbers must not repeat
 * inside a tenant, and the eval set renders the same invoice as PDF and XML under one id, so PDF and
 * image documents use ids 0000-0049 and XML documents ids 0050-0099.
 */

export type Tenant = 'acme' | 'globex';

/**
 * approve:  approve what the pipeline read (XML is exact).
 * correct:  approve the ground truth over the model's reading, as a careful reviewer would; the
 *           corrections recorded are exactly the fields the model got wrong.
 * review:   leave it waiting in `needs_review`.
 * fail:     a broken file; it must end `failed` with `failureCode`.
 */
export type Target = 'approve' | 'correct' | 'review' | 'fail';

export interface SeedItem {
  tenant: Tenant;
  /** File name shown in the app. */
  name: string;
  target: Target;
  /** Eval-set id (`invoice-0003`) or a generated broken file. */
  source:
    | { kind: 'dataset'; id: string; ext: 'pdf' | 'png' | 'jpg' | 'xml' }
    | { kind: 'broken'; failure: BrokenKind };
  /** For `fail`: the code the pipeline must give. */
  failureCode?: string;
}

export type BrokenKind = 'xml-malformed' | 'xml-doctype' | 'pdf-corrupt' | 'xml-currency';

const id = (n: number) => `invoice-${String(n).padStart(4, '0')}`;

const dataset = (
  tenant: Tenant,
  n: number,
  ext: 'pdf' | 'png' | 'jpg' | 'xml',
  target: Target,
): SeedItem => ({
  tenant,
  name: `${id(n)}.${ext}`,
  target,
  source: { kind: 'dataset', id: id(n), ext },
});

/** One per input variant the product claims to read: clean, many lines, many pages, noise, tilt, low resolution, EXIF rotation. */
const ACME_VISION: Array<[number, 'pdf' | 'png' | 'jpg']> = [
  [0, 'pdf'],
  [1, 'pdf'],
  [2, 'pdf'],
  [4, 'pdf'],
  [5, 'pdf'],
  [3, 'png'],
  [11, 'png'],
  [19, 'png'],
  [6, 'jpg'],
  [9, 'jpg'],
  [14, 'jpg'],
  [24, 'jpg'],
];
const ACME_VISION_REVIEW: Array<[number, 'pdf' | 'png' | 'jpg']> = [
  [7, 'pdf'],
  [13, 'jpg'],
  [18, 'png'],
];

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const SEED_PLAN: readonly SeedItem[] = [
  ...ACME_VISION.map(([n, ext]) => dataset('acme', n, ext, 'correct')),
  ...range(50, 87).map((n) => dataset('acme', n, 'xml', 'approve')),
  ...ACME_VISION_REVIEW.map(([n, ext]) => dataset('acme', n, ext, 'review')),
  ...range(88, 89).map((n) => dataset('acme', n, 'xml', 'review')),
  broken('acme', 'xml-malformed', 'SAMPLE-broken-truncated.xml', 'XML_MALFORMED'),
  broken('acme', 'xml-doctype', 'SAMPLE-broken-doctype.xml', 'XML_FORBIDDEN_CONSTRUCT'),
  broken('acme', 'pdf-corrupt', 'SAMPLE-broken.pdf', 'PDF_INVALID'),
  broken('acme', 'xml-currency', 'SAMPLE-broken-currency.xml', 'XML_UNSUPPORTED_CURRENCY'),
  ...range(90, 95).map((n) => dataset('globex', n, 'xml', 'approve')),
  dataset('globex', 96, 'xml', 'review'),
];

function broken(tenant: Tenant, failure: BrokenKind, name: string, failureCode: string): SeedItem {
  return { tenant, name, target: 'fail', source: { kind: 'broken', failure }, failureCode };
}

/** Playwright and Vitest both run from apps/web. */
export const DATASET_DIR = join(process.cwd(), '..', '..', 'eval', 'datasets', 'v1', 'documents');

const MIME = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  xml: 'application/xml',
};

export interface SeedFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/**
 * The bytes to upload. The API dedupes by content hash per tenant, and the dev database already
 * holds many eval files, so every run marks its bytes with `runId`: an XML comment, or bytes after
 * the end marker of a PDF/PNG/JPEG, which readers ignore. The visible document is unchanged.
 */
export function seedFile(item: SeedItem, runId: string): SeedFile {
  const mark = `SAMPLE demo seed ${runId}`;
  if (item.source.kind === 'broken') {
    return { name: item.name, ...brokenFile(item.source.failure, mark) };
  }
  const { id: docId, ext } = item.source;
  const bytes = readFileSync(join(DATASET_DIR, `${docId}.${ext}`));
  const buffer =
    ext === 'xml'
      ? Buffer.from(markXml(bytes.toString('utf8'), mark))
      : Buffer.concat([bytes, Buffer.from(`\n% ${mark}\n`)]);
  return { name: item.name, mimeType: MIME[ext], buffer };
}

function markXml(xml: string, mark: string): string {
  return xml.replace('<HDon>', `<!-- ${mark} -->\n<HDon>`);
}

/** A valid eval XML to break in one known way. */
const BASE_XML = id(97);

/** `text.replace` that fails loudly when `find` is absent: a silent no-op would upload a valid file. */
function mustReplace(text: string, find: string, by: string): string {
  if (!text.includes(find)) throw new Error(`${BASE_XML}.xml has no ${find}`);
  return text.replace(find, by);
}

function brokenFile(kind: BrokenKind, mark: string): Omit<SeedFile, 'name'> {
  const xml = markXml(readFileSync(join(DATASET_DIR, `${BASE_XML}.xml`), 'utf8'), mark);
  switch (kind) {
    case 'xml-malformed': {
      // Cut in the middle of the line items: not well-formed.
      const cut = xml.indexOf('</HHDVu>');
      if (cut === -1) throw new Error(`${BASE_XML}.xml has no </HHDVu>`);
      return { mimeType: MIME.xml, buffer: Buffer.from(xml.slice(0, cut)) };
    }
    case 'xml-doctype':
      // An external entity (XXE). The parser refuses any DOCTYPE before reading it.
      return {
        mimeType: MIME.xml,
        buffer: Buffer.from(
          mustReplace(
            xml,
            '<HDon>',
            '<!DOCTYPE HDon [<!ENTITY sample SYSTEM "file:///etc/hostname">]>\n<HDon>',
          ),
        ),
      };
    case 'xml-currency':
      return {
        mimeType: MIME.xml,
        buffer: Buffer.from(
          mustReplace(xml, `<DVTTe>${currencyOf(xml)}</DVTTe>`, '<DVTTe>XAU</DVTTe>'),
        ),
      };
    case 'pdf-corrupt':
      // The magic bytes pass the upload check; the body is not a PDF.
      return {
        mimeType: MIME.pdf,
        buffer: Buffer.from(`%PDF-1.7\n% ${mark}\nthis is not a PDF body\n%%EOF\n`),
      };
  }
}

function currencyOf(xml: string): string {
  const start = xml.indexOf('<DVTTe>');
  if (start === -1) throw new Error(`${BASE_XML}.xml has no <DVTTe>`);
  return xml.slice(start + '<DVTTe>'.length, start + '<DVTTe>'.length + 3);
}

export function newRunId(): string {
  return randomUUID();
}

/** The ground truth of a dataset item, as an Invoice without `fieldMeta`. */
export function groundTruth(item: SeedItem): Record<string, unknown> {
  if (item.source.kind !== 'dataset') throw new Error(`${item.name} has no ground truth`);
  const truth = JSON.parse(
    readFileSync(join(DATASET_DIR, `${item.source.id}.expected.json`), 'utf8'),
  ) as Record<string, unknown>;
  delete truth.fieldMeta;
  return truth;
}
