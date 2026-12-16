import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { colorToHex, componentsOf, flatten, resolveAll, TokenError } from '../src/resolve.mjs';

const color = (hex) => ({ colorSpace: 'srgb', components: componentsOf(hex), hex });

describe('flatten', () => {
  it('inherits $type from the closest group and keeps descriptions', () => {
    const map = flatten({
      color: { $type: 'color', slate: { 50: { $value: color('#f8fafc'), $description: 'page' } } },
    });
    assert.deepEqual([...map.keys()], ['color.slate.50']);
    assert.equal(map.get('color.slate.50').type, 'color');
    assert.equal(map.get('color.slate.50').description, 'page');
  });

  it('refuses a token whose type cannot be determined', () => {
    assert.throws(() => flatten({ a: { $value: color('#000000') } }), /a has no \$type/);
  });

  it('refuses names that would break reference syntax', () => {
    assert.throws(
      () => flatten({ $type: 'color', 'a.b': { $value: color('#000000') } }),
      /must not contain/,
    );
  });

  it('refuses types it does not implement', () => {
    assert.throws(
      () => flatten({ $type: 'shadow', s: { $value: {} } }),
      /unsupported \$type "shadow"/,
    );
  });
});

describe('colours', () => {
  it('reads the 2025.10 colour object', () => {
    assert.equal(colorToHex(color('#1e3a5f'), 'x'), '#1e3a5f');
  });

  it('refuses a bare hex string (not the 2025.10 shape)', () => {
    const own = flatten({ $type: 'color', a: { $value: '#1e3a5f' } });
    assert.throws(() => resolveAll(own), /must be a reference/);
  });

  it('refuses hex that disagrees with components, and says which components to write', () => {
    const value = { colorSpace: 'srgb', components: componentsOf('#000000'), hex: '#1e3a5f' };
    assert.throws(
      () => colorToHex(value, 'x'),
      (err) => {
        assert.ok(err instanceof TokenError);
        assert.match(err.message, /does not match components/);
        assert.match(err.message, /\[0\.1176,0\.2275,0\.3725\]/);
        return true;
      },
    );
  });

  it('refuses other colour spaces, out-of-range components and transparency', () => {
    assert.throws(
      () => colorToHex({ colorSpace: 'oklch', components: [0.5, 0.1, 20] }, 'x'),
      /only colorSpace "srgb"/,
    );
    assert.throws(
      () => colorToHex({ colorSpace: 'srgb', components: [1.2, 0, 0] }, 'x'),
      /three numbers from 0 to 1/,
    );
    assert.throws(
      () => colorToHex({ ...color('#000000'), alpha: 0.5 }, 'x'),
      /alpha is not supported/,
    );
  });

  it('round-trips every 8-bit channel through components', () => {
    for (let v = 0; v < 256; v++) {
      const hex = '#' + v.toString(16).padStart(2, '0').repeat(3);
      assert.equal(colorToHex(color(hex), 'x'), hex);
    }
  });
});

describe('resolveAll', () => {
  const base = flatten({
    color: { $type: 'color', navy: { 700: { $value: color('#1e3a5f') } } },
    layout: { $type: 'dimension', radius: { $value: { value: 0.5, unit: 'rem' } } },
  });

  it('follows references, also through another reference', () => {
    const own = flatten({
      theme: {
        $type: 'color',
        primary: { $value: '{color.navy.700}' },
        ring: { $value: '{theme.primary}' },
      },
    });
    const out = resolveAll(own, base);
    assert.equal(out.get('theme.primary').css, '#1e3a5f');
    assert.equal(out.get('theme.ring').css, '#1e3a5f');
  });

  it('renders dimensions with their unit', () => {
    assert.equal(resolveAll(base).get('layout.radius').css, '0.5rem');
    const bad = flatten({ $type: 'dimension', r: { $value: { value: 1, unit: 'em' } } });
    assert.throws(() => resolveAll(bad), /unit must be "px" or "rem"/);
  });

  it('names an unknown reference', () => {
    const own = flatten({ theme: { $type: 'color', primary: { $value: '{color.navy.900}' } } });
    assert.throws(
      () => resolveAll(own, base),
      /unknown reference \{color\.navy\.900\} \(from theme\.primary\)/,
    );
  });

  it('detects a cycle', () => {
    const own = flatten({
      theme: { $type: 'color', a: { $value: '{theme.b}' }, b: { $value: '{theme.a}' } },
    });
    assert.throws(() => resolveAll(own), /reference cycle: theme\.a -> theme\.b -> theme\.a/);
  });

  it('refuses a reference to a token of another type', () => {
    const own = flatten({ theme: { $type: 'color', a: { $value: '{layout.radius}' } } });
    assert.throws(
      () => resolveAll(own, base),
      /is color but references \{layout\.radius\} of type dimension/,
    );
  });
});
