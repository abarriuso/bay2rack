import './page.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { parseCustomizer } from '../src/customizer.js';

const { S } = await import('../src/state.js');
const { b64url, hashString, readHash, shortHash, startValues, unb64url } = await import('../src/hash.js');
const scad = readFileSync(new URL('../../src/bay2rack.scad', import.meta.url), 'utf8');

beforeEach(() => {
  S.params = Object.fromEntries(parseCustomizer(scad).flatMap((s) => s.params).map((p) => [p.name, p]));
  S.defaults = Object.fromEntries(Object.values(S.params).map((p) => [p.name, p.value]));
  S.values = { ...S.defaults };
});

const mine = () => ({ ...S.defaults, bays: 5, rack_modules: 'kvm:jet+nano,vent', label_text: 'Mi NAS = ñ & "x"' });

test('a link brings back the same settings, readable or short', () => {
  const want = mine();
  for (const link of [hashString(want), shortHash(want)]) {
    S.values = { ...S.defaults };
    readHash(link);
    assert.deepEqual(S.values, want, link);
  }
});

test('boxes stay readable in the link', () => {
  assert.match(hashString(mine()), /rack_modules=kvm:jet\+nano,vent/);
});

test('the short link is used only when it is shorter', () => {
  const few = { ...S.defaults, bays: 2 };
  assert.equal(shortHash(few), hashString(few));
  const many = { ...mine(), label_text: 'a'.repeat(200) };
  assert.match(shortHash(many), /^#z=[\w-]+$/);
  assert.ok(shortHash(many).length < hashString(many).length);
});

test('an address without settings, or a place in the page, is the first look', () => {
  for (const h of ['', '#', '#gallery']) { S.values = {}; readHash(h); assert.deepEqual(S.values, startValues()); }
  assert.equal(startValues().bays, 4);
});

test('a broken or strange link does not break the page', () => {
  for (const h of ['#z=%%%', '#z=abcd', '#bays=lots', '#nothing=1&__proto__=2']) {
    S.values = { ...S.defaults };
    readHash(h);
    assert.deepEqual(S.values, S.defaults, h);
  }
  readHash('#bays=9999');
  assert.equal(S.values.bays, S.params.bays.max);
});

test('links with the old names of the cases still work', () => {
  readHash('#case_model=definer5');
  assert.equal(S.values.case_model, 'quiet_mid');
});

test('base64 for addresses keeps every byte', () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  assert.match(b64url(all), /^[\w-]+$/);
  assert.deepEqual(unb64url(b64url(all)), all);
});
