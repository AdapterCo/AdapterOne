import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { GROUPS, locate, pickBranch } from '../lib/nav.mjs';

test('every menu item has a page, appears once and is found from its detail pages', () => {
  const items = GROUPS.flatMap(g => g.items);
  assert.equal(new Set(items.map(i => i.href)).size, items.length);
  for (const i of items) assert.ok(existsSync(new URL(`../app/(panel)${i.href === '/' ? '' : i.href}/page.tsx`, import.meta.url)), i.href);
  assert.equal(locate('/shifts/abc').item.href, '/shifts');
  assert.equal(locate('/shifts/abc').exact, false);
  assert.equal(locate('/').item.label, 'Visão geral');
  assert.equal(locate('/account'), null);
});

test('a remembered store of another company, or with a single store, means all stores', () => {
  const two = [{ id: 'a' }, { id: 'b' }];
  assert.equal(pickBranch(two, 'b'), 'b');
  assert.equal(pickBranch(two, 'x'), '');
  assert.equal(pickBranch(two, ''), '');
  assert.equal(pickBranch([{ id: 'a' }], 'a'), '');
});
