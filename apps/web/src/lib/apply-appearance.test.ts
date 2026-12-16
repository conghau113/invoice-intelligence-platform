import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPalette, applyTheme } from './apply-appearance';

// The few DOM parts these functions touch; the real browser is covered by e2e/appearance.spec.ts.
function fakeBrowser(protocol: string, classes: string[]) {
  const set = new Set(classes);
  const doc = {
    cookie: '',
    documentElement: {
      dataset: {} as Record<string, string>,
      classList: {
        add: (c: string) => set.add(c),
        remove: (...cs: string[]) => cs.forEach((c) => set.delete(c)),
        contains: (c: string) => set.has(c),
      },
    },
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', { location: { protocol } });
  return { doc, classes: () => [...set] };
}

describe('apply-appearance', () => {
  let browser: ReturnType<typeof fakeBrowser>;
  beforeEach(() => {
    browser = fakeBrowser('http:', ['font-sans', 'dark']);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('replaces the mode class, keeps the others and writes the cookie', () => {
    applyTheme('system');
    expect(browser.classes()).toEqual(['font-sans', 'system']);
    expect(browser.doc.cookie).toMatch(/^theme=system; /);
    applyTheme('light');
    expect(browser.classes()).toEqual(['font-sans']);
    expect(browser.doc.cookie).toMatch(/^theme=light; /);
  });

  it('sets the palette on <html> and writes the cookie', () => {
    applyPalette('forest');
    expect(browser.doc.documentElement.dataset.palette).toBe('forest');
    expect(browser.doc.cookie).toMatch(/^palette=forest; /);
  });

  it('marks the cookies secure on https only', () => {
    applyTheme('dark');
    expect(browser.doc.cookie).not.toContain('secure');
    const https = fakeBrowser('https:', []);
    applyTheme('dark');
    expect(https.doc.cookie).toMatch(/; secure$/);
    applyPalette('cream');
    expect(https.doc.cookie).toMatch(/; secure$/);
  });
});
