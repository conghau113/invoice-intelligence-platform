import { describe, expect, it } from 'vitest';
import { groupedNavItems, NAV_ITEMS, visibleNavItems } from './nav-items';

// Same permission lists the API returns from /auth/me for each role (apps/api permissions.ts).
const VIEWER = ['document:read', 'qa:ask', 'insights:read'];
const ACCOUNTANT = [...VIEWER, 'document:create', 'document:approve'];
const ADMIN = [...ACCOUNTANT, 'document:manage', 'tenant:manage'];
const ids = (p: string[]) => visibleNavItems(p).map((i) => i.id);

describe('visibleNavItems', () => {
  it('viewer sees no upload and no administration', () =>
    expect(ids(VIEWER)).toEqual(['documents', 'ask', 'insights', 'appearance']));
  it('accountant can upload but not manage members', () =>
    expect(ids(ACCOUNTANT)).toEqual(['documents', 'upload', 'ask', 'insights', 'appearance']));
  it('tenant admin sees everything', () => expect(ids(ADMIN)).toEqual(NAV_ITEMS.map((i) => i.id)));
  it('no permission: only personal settings, no data screen (deny by default)', () =>
    expect(ids([])).toEqual(['appearance']));
  it('the only item without a permission is the browser-only appearance page', () =>
    expect(NAV_ITEMS.filter((i) => i.permission === null).map((i) => i.id)).toEqual([
      'appearance',
    ]));
});

describe('groupedNavItems', () => {
  const shape = (p: string[]) => groupedNavItems(p).map((g) => [g.id, g.items.map((i) => i.id)]);
  it('puts every visible item under its section, keeping the menu order', () => {
    expect(shape(ADMIN)).toEqual([
      ['workspace', ['documents', 'upload']],
      ['analysis', ['ask', 'insights']],
      ['settings', ['members', 'appearance']],
    ]);
  });
  it('leaves out a section with nothing visible', () => {
    expect(shape(VIEWER)).toEqual([
      ['workspace', ['documents']],
      ['analysis', ['ask', 'insights']],
      ['settings', ['appearance']],
    ]);
    expect(shape(['document:read'])).toEqual([
      ['workspace', ['documents']],
      ['settings', ['appearance']],
    ]);
  });
  it('never invents or drops an item', () => {
    expect(groupedNavItems(ADMIN).flatMap((g) => g.items.map((i) => i.id))).toEqual(
      NAV_ITEMS.map((i) => i.id),
    );
  });
});
