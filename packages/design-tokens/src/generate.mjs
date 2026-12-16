import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { failingPairs } from './contrast.mjs';
import { flatten, resolveAll, TokenError } from './resolve.mjs';

const THEME_FILE = /^([a-z][a-z0-9-]*)\.(light|dark)\.tokens\.json$/;
// A name written as a CSS custom property (--<name>): one level, lower case, digits and dashes.
const CSS_NAME = /^[a-z][a-z0-9-]*$/;

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new TokenError(`${file}: ${err.message}`);
  }
}

/** One file of themes/: its palette and mode (from the name) and its `theme` tokens. */
function loadTheme(dir, file, palettes) {
  const m = THEME_FILE.exec(file);
  if (!m) throw new TokenError(`themes/${file}: name must be <palette>.<light|dark>.tokens.json`);
  if (!palettes.includes(m[1]))
    throw new TokenError(`themes/${file}: palette "${m[1]}" is not in themes.json`);
  const tree = readJson(join(dir, 'themes', file));
  const keys = Object.keys(tree).filter((k) => !k.startsWith('$'));
  if (keys.length !== 1 || keys[0] !== 'theme')
    throw new TokenError(`themes/${file}: the only group must be "theme"`);
  const tokens = flatten(tree, `themes/${file}`);
  for (const path of tokens.keys()) checkCssName(path.split('.').slice(1), `themes/${file}`, path);
  return { palette: m[1], mode: m[2], file, tokens };
}

/**
 * Loads a token directory:
 *   themes.json                     { "default": "<palette>", "palettes": ["<palette>", ...] }
 *   primitives.tokens.json          raw values: group `color` (referenced only) and `layout` (emitted as --<name>)
 *   themes/<palette>.<mode>.tokens.json   group `theme`: semantic names -> references to primitives
 *   contrast-pairs.json             [[foreground, background, minimum], ...] checked for every theme
 */
export function loadTokens(dir) {
  const manifest = readJson(join(dir, 'themes.json'));
  if (!Array.isArray(manifest.palettes) || manifest.palettes.length === 0) {
    throw new TokenError('themes.json: "palettes" must list at least one palette');
  }
  if (!manifest.palettes.includes(manifest.default)) {
    throw new TokenError(`themes.json: default "${manifest.default}" is not in palettes`);
  }
  const primitives = flatten(
    readJson(join(dir, 'primitives.tokens.json')),
    'primitives.tokens.json',
  );
  checkPrimitives(primitives);
  const pairs = checkPairs(readJson(join(dir, 'contrast-pairs.json')));

  let files;
  try {
    files = readdirSync(join(dir, 'themes')).filter((f) => !f.startsWith('.'));
  } catch (err) {
    throw new TokenError(`themes/: ${err.message}`);
  }
  const themes = files.sort().map((file) => loadTheme(dir, file, manifest.palettes));
  for (const palette of manifest.palettes) {
    for (const mode of ['light', 'dark']) {
      if (!themes.some((t) => t.palette === palette && t.mode === mode)) {
        throw new TokenError(`themes/${palette}.${mode}.tokens.json is missing`);
      }
    }
  }
  return { manifest, primitives, pairs, themes };
}

/** Primitives have two groups: `color` (only referenced) and `layout` (dimensions written as --<name>). */
export function checkPrimitives(primitives) {
  for (const path of primitives.keys()) {
    const [group, ...rest] = path.split('.');
    if (group === 'layout') {
      checkCssName(rest, 'primitives.tokens.json', path);
      if (primitives.get(path).type !== 'dimension') {
        throw new TokenError(`primitives.tokens.json: ${path} must be a dimension`);
      }
    } else if (group !== 'color') {
      throw new TokenError(
        `primitives.tokens.json: ${path}: top-level groups are "color" and "layout"`,
      );
    }
  }
}

function checkCssName(parts, source, path) {
  if (parts.length !== 1 || !CSS_NAME.test(parts[0])) {
    throw new TokenError(
      `${source}: ${path}: becomes a CSS variable, so it must be one level named [a-z][a-z0-9-]*`,
    );
  }
}

// A malformed pair must fail loudly: `ratio < undefined` is false, so a pair without a minimum
// would otherwise pass forever and the gate would be off without anyone noticing.
export function checkPairs(pairs) {
  if (!Array.isArray(pairs) || pairs.length === 0) {
    throw new TokenError('contrast-pairs.json: must be a non-empty array of pairs');
  }
  pairs.forEach((pair, i) => {
    const ok =
      Array.isArray(pair) &&
      pair.length === 3 &&
      typeof pair[0] === 'string' &&
      typeof pair[1] === 'string' &&
      typeof pair[2] === 'number' &&
      pair[2] >= 1 &&
      pair[2] <= 21;
    if (!ok) {
      throw new TokenError(
        `contrast-pairs.json: item ${i} must be [foreground, background, minimum 1..21], got ${JSON.stringify(pair)}`,
      );
    }
  });
  return pairs;
}

/** Resolves everything and checks names and contrast. Throws TokenError with every problem found. */
export function resolveTokens(loaded) {
  const { manifest, primitives, pairs, themes } = loaded;
  const primitiveValues = resolveAll(primitives);
  const layout = [...primitiveValues].filter(([p]) => p.startsWith('layout.'));

  const problems = [];
  const resolved = themes.map((t) => {
    const values = resolveAll(t.tokens, primitives);
    for (const [path, v] of values) {
      if (v.type !== 'color') problems.push(`${t.file}: ${path} must be a colour`);
    }
    const colors = new Map([...values].map(([p, v]) => [p.slice('theme.'.length), v.css]));
    for (const f of failingPairs(colors, pairs)) {
      problems.push(`${t.file}: contrast ${f.fg} on ${f.bg}: ${f.reason}`);
    }
    return { ...t, values };
  });

  // Every theme must define the same names, or a palette switch would leave stale colours.
  const reference = [...resolved[0].values.keys()].join(',');
  for (const t of resolved) {
    if ([...t.values.keys()].join(',') !== reference) {
      problems.push(`${t.file}: tokens differ from ${resolved[0].file} (same names, same order)`);
    }
  }
  if (problems.length > 0) throw new TokenError(problems.join('\n'));
  return { manifest, layout, themes: resolved };
}

function block(selectors, entries, indent = '') {
  const selector = selectors.split('\n').join(`\n${indent}`);
  const lines = [];
  for (const [name, value, description] of entries) {
    if (description) lines.push(`${indent}  /* ${description.replaceAll('*/', '* /')} */`);
    lines.push(`${indent}  --${name}: ${value};`);
  }
  return `${indent}${selector} {\n${lines.join('\n')}\n${indent}}\n`;
}

// Plain code-unit order, so the output does not depend on the machine's locale.
function byName(a, b) {
  if (a.palette === b.palette) return 0;
  return a.palette < b.palette ? -1 : 1;
}

/**
 * The web's stylesheet: variables per palette and mode, then the Tailwind colour mapping.
 * Order and specificity carry the cascade: all light blocks, then all dark blocks, then the dark
 * blocks again for `.system` inside `@media (prefers-color-scheme: dark)`; in each, the default
 * palette (0,1,0) comes before the others (0,1,0 light, 0,2,0 dark), so a later or more specific
 * selector always wins.
 */
export function renderWebCss({ manifest, layout, themes }) {
  const themeEntries = (t, withDescriptions = true) =>
    [...t.values].map(([p, v]) => [
      p.slice('theme.'.length),
      v.css,
      withDescriptions ? v.description : undefined,
    ]);
  const isDefault = (t) => t.palette === manifest.default;
  // The default palette also answers to its own id, so an element inside a page in another
  // palette can show it (the palette picker's swatches).
  const selector = (t, modeClass) => {
    const own = `[data-palette='${t.palette}']`;
    if (t.mode === 'light') return isDefault(t) ? `:root,\n${own}` : own;
    return isDefault(t) ? `.${modeClass},\n.${modeClass}${own}` : `.${modeClass}${own}`;
  };
  const inMode = (mode) =>
    themes
      .filter((t) => t.mode === mode)
      .sort((a, b) => Number(isDefault(b)) - Number(isDefault(a)) || byName(a, b));
  const light = inMode('light');
  const dark = inMode('dark');

  const parts = [
    '/*\n' +
      ' * GENERATED by packages/design-tokens (`pnpm tokens:build`). Do not edit this file:\n' +
      ' * change the token files in packages/design-tokens/tokens/ and rebuild. `pnpm check:tokens`\n' +
      ' * fails when this file is stale or edited by hand.\n' +
      ' * Light is the default; on <html>, `.dark` picks dark and `.system` follows the operating\n' +
      ' * system (prefers-color-scheme); `data-palette` picks a palette other than the default.\n' +
      ' * Every text/background pair in contrast-pairs.json passes WCAG AA for every palette and\n' +
      ' * mode, or the build refuses to write.\n' +
      ' */\n',
  ];
  for (const t of light) {
    const entries = themeEntries(t);
    if (isDefault(t)) {
      entries.push(...layout.map(([p, v]) => [p.slice('layout.'.length), v.css, v.description]));
    }
    parts.push(block(selector(t, 'dark'), entries));
  }
  for (const t of dark) parts.push(block(selector(t, 'dark'), themeEntries(t)));
  parts.push(
    '/* "Follow the system": the same dark values when the operating system asks for dark. */\n' +
      '@media (prefers-color-scheme: dark) {\n' +
      dark.map((t) => block(selector(t, 'system'), themeEntries(t, false), '  ')).join('\n') +
      '}\n',
  );
  const mapping = themeEntries(light[0]).map(([n]) => `  --color-${n}: var(--${n});`);
  parts.push(
    '/* Tailwind utilities (bg-primary, text-muted-foreground, ...) read the variables above. */\n' +
      `@theme inline {\n${mapping.join('\n')}\n}\n`,
  );
  return parts.join('\n');
}

export function generate(dir) {
  return renderWebCss(resolveTokens(loadTokens(dir)));
}
