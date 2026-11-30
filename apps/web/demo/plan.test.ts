import { describe, expect, it } from 'vitest';
import { groundTruth, SEED_PLAN, seedFile, type SeedItem } from './plan';

const ofTenant = (t: SeedItem['tenant']) => SEED_PLAN.filter((i) => i.tenant === t);
const approved = (items: SeedItem[]) =>
  items.filter((i) => i.target === 'approve' || i.target === 'correct');

describe('demo seed plan (T7.7)', () => {
  it('gives acme 50 approved invoices, some waiting for review and some broken files', () => {
    const acme = ofTenant('acme');
    expect(approved(acme)).toHaveLength(50);
    expect(acme.filter((i) => i.target === 'review').length).toBeGreaterThan(0);
    expect(acme.filter((i) => i.target === 'fail').length).toBeGreaterThanOrEqual(3);
  });

  it('gives globex its own approved invoices, so switching tenant shows other data', () => {
    expect(approved(ofTenant('globex')).length).toBeGreaterThan(0);
  });

  it('never repeats an invoice number inside a tenant', () => {
    for (const tenant of ['acme', 'globex'] as const) {
      const numbers = ofTenant(tenant)
        .filter((i) => i.source.kind === 'dataset')
        .map((i) => `${String(groundTruth(i).series)}/${String(groundTruth(i).invoiceNo)}`);
      expect(new Set(numbers).size, tenant).toBe(numbers.length);
    }
  });

  it('uses no prompt-injection document from the eval set', () => {
    expect(SEED_PLAN.filter((i) => i.name.startsWith('injection'))).toEqual([]);
  });

  it('gives every broken file the failure code it must end with', () => {
    for (const item of SEED_PLAN.filter((i) => i.target === 'fail')) {
      expect(item.failureCode, item.name).toMatch(/^[A-Z_]+$/);
    }
  });

  it('marks the bytes per run, so a second run is not deduplicated, and keeps XML well placed', () => {
    for (const item of SEED_PLAN) {
      const a = seedFile(item, 'run-a');
      const b = seedFile(item, 'run-b');
      expect(a.buffer.equals(b.buffer), item.name).toBe(false);
      expect(seedFile(item, 'run-a').buffer.equals(a.buffer), item.name).toBe(true);
      if (a.mimeType === 'application/xml') {
        // The mark is a comment after the XML declaration, which must stay first.
        expect(a.buffer.toString('utf8').startsWith('<?xml'), item.name).toBe(true);
      }
    }
  });

  it('keeps the original document bytes in front of the mark for PDFs and photos', () => {
    const photo = SEED_PLAN.find((i) => i.name === 'invoice-0006.jpg') as SeedItem;
    const marked = seedFile(photo, 'run-a').buffer;
    // JPEG starts with FFD8; the original bytes end with FFD9 before the appended mark.
    expect(marked.subarray(0, 2).toString('hex')).toBe('ffd8');
    expect(marked.includes(Buffer.from('SAMPLE demo seed run-a'))).toBe(true);
  });
});

describe('broken demo files (T7.7)', () => {
  const brokenOf = (code: string) => {
    const item = SEED_PLAN.find((i) => i.failureCode === code) as SeedItem;
    return seedFile(item, 'run-a').buffer.toString('utf8');
  };

  it('cuts the malformed XML inside the line items, so it has no closing root', () => {
    const xml = brokenOf('XML_MALFORMED');
    expect(xml).toContain('<HHDVu>');
    expect(xml).not.toContain('</HHDVu>');
    expect(xml).not.toContain('</HDon>');
  });

  it('puts an external entity in a DOCTYPE before the root of an otherwise valid invoice', () => {
    const xml = brokenOf('XML_FORBIDDEN_CONSTRUCT');
    expect(xml).toMatch(/<!DOCTYPE HDon \[<!ENTITY sample SYSTEM "file:[^"]+">\]>\n<HDon>/);
    expect(xml).toContain('</HDon>');
  });

  it('changes the one currency to XAU and leaves the rest of the invoice whole', () => {
    const xml = brokenOf('XML_UNSUPPORTED_CURRENCY');
    expect(xml.match(/<DVTTe>/g)).toHaveLength(1);
    expect(xml).toContain('<DVTTe>XAU</DVTTe>');
    expect(xml).toContain('</HDon>');
  });

  it('gives the corrupt PDF the magic bytes the upload checks and no PDF objects', () => {
    const pdf = brokenOf('PDF_INVALID');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf).not.toMatch(/\bobj\b/);
  });
});
