import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as parser from './parser.mjs';
import { buildCompendium } from './runner.mjs';

const tabs = { 1662574278: 'Weapon Perks', 618967225: 'Arc', 1186062409: 'Solar' };
/** A sheet with this many rows in each tab; a tab without a number is gone. */
const sheet = (rows) => async (url) => {
  const gid = new URL(url).searchParams.get('gid');
  if (!gid) return Object.keys(rows).map((id) => `<a href="?gid=${id}">${tabs[id]}</a>`).join('');
  const body = Array.from({ length: rows[gid] }, (_, i) => `<tr><th>${i + 2}</th><td>Perk ${i}</td><td>Text ${i}</td></tr>`);
  return `<table class="waffle"><tr><th>1</th><td>Name</td><td>Description</td></tr>${body.join('')}</table>`;
};
const full = { 1662574278: 40, 618967225: 20, 1186062409: 20 };
const short = { 1662574278: 20, 1186062409: 20 };
const first = await buildCompendium({ parser, load: sheet(full), now: '2026-12-01T00:00:00Z' });
/** Imports again; the read numbers in `shortReads` come back short. */
async function again(shortReads, options) {
  let read = 0;
  const waits = [];
  const captured = [];
  const result = buildCompendium({
    parser,
    previous: first.data,
    now: '2026-12-02T00:00:00Z',
    load: (url) => {
      if (!url.includes('gid=')) read++;
      return sheet(shortReads.includes(read) ? short : full)(url);
    },
    sleep: async (ms) => waits.push(ms),
    capture: async ({ attempt }) => captured.push(attempt),
    ...options,
  });
  return { result: await result.catch((error) => error), waits, captured };
}

for (const scheduled of [true, false]) {
  const kind = scheduled ? 'scheduled' : 'manual';
  test(`a ${kind} run reads a short sheet again`, async () => {
    const { result, waits, captured } = await again([1, 2], { scheduled });
    assert.deepEqual(result, { changed: false, data: first.data });
    assert.deepEqual(waits, [5000, 10000]);
    assert.deepEqual(captured, [1, 2]);
  });
  test(`a ${kind} run refuses after three short reads and names each tab`, async () => {
    const { result, captured } = await again([1, 2, 3], { scheduled, recentGood: async () => false });
    assert.match(result.message, /gone: Arc \(20 rows before, gone now\), Weapon Perks \(40 rows before, 20 now\)\. The last good data stays online\./);
    assert.doesNotMatch(result.message, /Solar/);
    assert.deepEqual(captured, [1, 2, 3]);
  });
}

test('only a scheduled run may end green after a refusal', async () => {
  const recentGood = async () => true;
  assert.deepEqual((await again([1, 2, 3], { scheduled: true, recentGood })).result,
    { changed: false, data: first.data, rejected: true });
  assert.ok((await again([1, 2, 3], { scheduled: false, recentGood })).result instanceof Error);
});
