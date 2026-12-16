// Reads design-token trees in the shape of the Design Tokens Format Module 2025.10
// (https://www.designtokens.org/tr/2025.10/format/): groups, `$value`, `$type`, `$description`,
// and references written `{group.token}`. Only the parts this repo uses are implemented:
// `color` (sRGB object) and `dimension` ({ value, unit }).

const REFERENCE = /^\{([^{}]+)\}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const TYPES = new Set(['color', 'dimension']);

export class TokenError extends Error {}

/**
 * Flattens a token tree into Map<path, { type, value, description }>.
 * `$type` is inherited from the closest parent group (format section 5.2.2).
 */
export function flatten(tree, source = 'tokens') {
  const out = new Map();
  const walk = (node, path, inheritedType) => {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) {
      throw new TokenError(`${source}: ${path.join('.') || '(root)'} must be an object`);
    }
    const type = node.$type ?? inheritedType;
    if ('$value' in node) {
      const name = path.join('.');
      if (!type) throw new TokenError(`${source}: ${name} has no $type (none on it or its groups)`);
      if (!TYPES.has(type))
        throw new TokenError(`${source}: ${name} has unsupported $type "${type}"`);
      out.set(name, { type, value: node.$value, description: node.$description, source });
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$')) continue;
      if (/[.{}]/.test(key))
        throw new TokenError(`${source}: name "${key}" must not contain . { or }`);
      walk(child, [...path, key], type);
    }
  };
  walk(tree, [], undefined);
  return out;
}

/** Hex for an sRGB colour value; checks that `hex`, when given, matches `components`. */
export function colorToHex(value, name) {
  if (value === null || typeof value !== 'object') {
    throw new TokenError(
      `${name}: a colour $value must be an object { colorSpace, components, hex }`,
    );
  }
  if (value.colorSpace !== 'srgb') {
    throw new TokenError(
      `${name}: only colorSpace "srgb" is supported, got ${JSON.stringify(value.colorSpace)}`,
    );
  }
  const c = value.components;
  if (
    !Array.isArray(c) ||
    c.length !== 3 ||
    c.some((n) => typeof n !== 'number' || n < 0 || n > 1)
  ) {
    throw new TokenError(`${name}: components must be three numbers from 0 to 1`);
  }
  if (value.alpha !== undefined && value.alpha !== 1) {
    throw new TokenError(`${name}: alpha is not supported (contrast needs opaque colours)`);
  }
  const fromComponents =
    '#' +
    c
      .map((n) =>
        Math.round(n * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  if (value.hex === undefined) return fromComponents;
  if (typeof value.hex !== 'string' || !HEX.test(value.hex)) {
    throw new TokenError(`${name}: hex must be #rrggbb, got ${JSON.stringify(value.hex)}`);
  }
  if (value.hex.toLowerCase() !== fromComponents) {
    throw new TokenError(
      `${name}: hex ${value.hex} does not match components (${fromComponents}). ` +
        `For ${value.hex} use "components": ${JSON.stringify(componentsOf(value.hex))}`,
    );
  }
  return fromComponents;
}

/** sRGB components (4 decimals) for a #rrggbb string; used to write and to repair token files. */
export function componentsOf(hex) {
  if (!HEX.test(hex)) throw new TokenError(`expected #rrggbb, got ${hex}`);
  const n = Number.parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round((v / 255) * 10000) / 10000);
}

function dimensionToCss(value, name) {
  if (value === null || typeof value !== 'object' || typeof value.value !== 'number') {
    throw new TokenError(
      `${name}: a dimension $value must be { value: number, unit: "px" | "rem" }`,
    );
  }
  if (value.unit !== 'px' && value.unit !== 'rem') {
    throw new TokenError(`${name}: unit must be "px" or "rem", got ${JSON.stringify(value.unit)}`);
  }
  return `${value.value}${value.unit}`;
}

/**
 * Resolves every token of `own` to a CSS value, following references into `own` and then `base`.
 * Returns Map<path, { type, css, description }>. Unknown references, cycles and bad values throw.
 */
export function resolveAll(own, base = new Map()) {
  const lookup = (path) => own.get(path) ?? base.get(path);
  const done = new Map();
  const resolveOne = (path, stack) => {
    if (done.has(path)) return done.get(path);
    if (stack.includes(path))
      throw new TokenError(`reference cycle: ${[...stack, path].join(' -> ')}`);
    const token = lookup(path);
    if (!token)
      throw new TokenError(`unknown reference {${path}} (from ${stack.at(-1) ?? 'root'})`);
    let result;
    const ref = typeof token.value === 'string' ? REFERENCE.exec(token.value) : null;
    if (ref) {
      const target = resolveOne(ref[1], [...stack, path]);
      if (target.type !== token.type) {
        throw new TokenError(
          `${path} is ${token.type} but references {${ref[1]}} of type ${target.type}`,
        );
      }
      result = { ...target, description: token.description };
    } else if (typeof token.value === 'string') {
      throw new TokenError(`${path}: a string $value must be a reference like {color.slate.50}`);
    } else if (token.type === 'color') {
      result = {
        type: 'color',
        css: colorToHex(token.value, path),
        description: token.description,
      };
    } else {
      result = {
        type: 'dimension',
        css: dimensionToCss(token.value, path),
        description: token.description,
      };
    }
    done.set(path, result);
    return result;
  };
  for (const path of own.keys()) resolveOne(path, []);
  return new Map([...own.keys()].map((p) => [p, done.get(p)]));
}
