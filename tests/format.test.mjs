import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.I18N = require('../renderer/strings.js');
I18N.setLang('da');
const { fmtSize, fmtEta, fmtCount, FILTERS, esc } = await import('../renderer/format.js');

test('fmtSize', () => {
  assert.equal(fmtSize(1536), '1,5 KiB');
  assert.ok(fmtSize(8.13 * 2 ** 30).endsWith(' GiB'));
});
test('fmtEta', () => {
  assert.equal(fmtEta(7 * 86400), '7d 0t'); // da: UnitDay=d, UnitHour=t
  assert.equal(fmtEta(-1), '∞');
});
test('fmtCount', () => {
  assert.equal(fmtCount(3, 120), '3 (120)');
  assert.equal(fmtCount(3, 0), '3');
});
test('FILTERS seeding', () => {
  assert.equal(FILTERS.find((f) => f[0] === 'seeding')[2]({ status: 'seeding' }), true);
});
test('esc', () => {
  assert.equal(esc('<a&"\'>'), '&lt;a&amp;&quot;&#39;&gt;');
});
