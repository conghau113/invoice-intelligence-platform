/* eslint-disable no-restricted-syntax -- the strings below are samples the rule must flag */
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

// Runs the web's real ESLint config on small snippets: the design-token rule must flag raw
// colours and leave token utilities alone.
const webRoot = fileURLToPath(new URL('../..', import.meta.url));
let eslint: ESLint;

async function tokenErrors(code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath: `${webRoot}src/lint-sample.tsx` });
  return (result?.messages ?? []).filter((m) => m.ruleId === 'no-restricted-syntax').length;
}

describe('design-token lint rule', () => {
  beforeAll(() => {
    eslint = new ESLint({ cwd: webRoot });
  });

  it('flags palette classes, arbitrary colours and colour literals in style', async () => {
    expect(await tokenErrors(`export const A = () => <div className="p-2 bg-slate-500" />;`)).toBe(
      1,
    );
    expect(
      await tokenErrors(`export const A = () => <div className="hover:text-red-700" />;`),
    ).toBe(1);
    expect(
      await tokenErrors('export const A = () => <div className={`border-t-[#ff0000]`} />;'),
    ).toBe(1);
    expect(
      await tokenErrors(`export const tone = { ok: 'bg-green-600', bad: 'text-[rgb(1,2,3)]' };`),
    ).toBe(2);
    expect(await tokenErrors(`export const A = () => <div style={{ color: '#ff0000' }} />;`)).toBe(
      1,
    );
    expect(
      await tokenErrors(`export const A = () => <div style={{ background: 'rgb(0 0 0)' }} />;`),
    ).toBe(1);
  }, 60_000);

  it('accepts token utilities, white/black and ordinary text', async () => {
    const code = `
      export const A = () => (
        <div className="bg-primary text-muted-foreground border-border bg-white grid-cols-12" style={{ width: '4rem' }}>
          red-500 is not a class here; text-red neither
        </div>
      );`;
    expect(await tokenErrors(code)).toBe(0);
  }, 60_000);
});
