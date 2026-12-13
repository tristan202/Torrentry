import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newlyDone } from '../renderer/notify.js';

const tor = (hash, complete) => ({ hash, name: hash, complete });

test('newlyDone reports only torrents that went from unfinished to finished', () => {
  assert.deepEqual(newlyDone('s1', [tor('A', false), tor('B', true)]), []); // første hentning
  assert.deepEqual(newlyDone('s1', [tor('A', true), tor('B', true), tor('C', true)]).map((t) => t.hash), ['A']); // C er ny og allerede færdig
  assert.deepEqual(newlyDone('s1', [tor('A', true)]), []);
  assert.deepEqual(newlyDone('s2', [tor('A', true)]), []); // hver server for sig
});
