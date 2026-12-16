import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

// Colours come from design tokens (packages/design-tokens → src/styles/tokens.css), used through
// semantic utilities such as bg-primary or text-muted-foreground. A numbered Tailwind palette class
// (bg-slate-500), an arbitrary colour (bg-[#fff]) or a colour literal in `style` would skip the
// palettes, the dark mode and the contrast gate.
// - Class check: every string in web code, not only className/cn/cva, so variant maps
//   (`const tone = { ok: 'bg-green-600' }`) are caught too. It matches Tailwind colour utilities
//   only (prefix-palette-step), so ordinary text does not trip it.
// - Style check: hex and colour functions inside a `style` prop.
// Not caught: colour names in `style` (`color: 'red'`), classes built from pieces at runtime.
// `white`/`black` stay allowed: a document page is paper-white in every theme (review viewers).
// Tested in src/styles/design-token-lint.test.ts.
const UTILITY =
  '(?:bg|text|border|border-[trblxy]|ring|ring-offset|outline|fill|stroke|from|via|to|divide|decoration|accent|caret|placeholder|shadow|inset-shadow)';
const PALETTE =
  '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)';
export const PALETTE_CLASS = String.raw`\b${UTILITY}-(?:${PALETTE}-\d{2,3}\b|\[(?:#|rgba?\(|hsla?\(|oklch\())`;
export const COLOUR_VALUE = String.raw`#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(`;
const classMessage =
  'Use a design-token utility (bg-primary, text-muted-foreground, ...), not a Tailwind palette or arbitrary colour.';
const styleMessage =
  'Use a design-token variable (var(--primary)) or utility, not a colour literal.';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: `Literal[value=/${PALETTE_CLASS}/]`, message: classMessage },
        { selector: `TemplateElement[value.raw=/${PALETTE_CLASS}/]`, message: classMessage },
        {
          selector: `JSXAttribute[name.name="style"] Literal[value=/${COLOUR_VALUE}/]`,
          message: styleMessage,
        },
        {
          selector: `JSXAttribute[name.name="style"] TemplateElement[value.raw=/${COLOUR_VALUE}/]`,
          message: styleMessage,
        },
      ],
    },
  },
  globalIgnores(['.next/**', 'next-env.d.ts']),
  {
    // The suite's own `test` refills the rate limit buckets first; Playwright's would not.
    files: ['e2e/*.spec.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@playwright/test',
              importNames: ['test', 'expect'],
              message: "Import them from './support/test'.",
            },
          ],
        },
      ],
    },
  },
]);
