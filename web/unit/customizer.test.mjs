import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { clampValue, fromPreset, humanize, parseCustomizer, same, scadLiteral } from '../src/customizer.js';

const scad = readFileSync(new URL('../../src/bay2rack.scad', import.meta.url), 'utf8');
const params = Object.fromEntries(parseCustomizer(scad).flatMap((s) => s.params).map((p) => [p.name, p]));
const number = (value, min, step, max) => ({ type: 'number', value, min, step, max });

test('the annotations of a file become sections and parameters', () => {
  const [size, look] = parseCustomizer(`
    ignored = 1;
    /* [Size] */
    // How many
    // bays
    bays = 3; // [1:1:6]
    dims = [10, 20.5]; // [0:200]
    /* [Look] */
    style = "a"; // [a:Plain, b]
    bold = true;
    computed = bays * 2;
    /* [Hidden] */
    secret = 1;`.replace(/^ +/gm, ''));
  assert.deepEqual(size, { name: 'Size', params: [
    { name: 'bays', type: 'number', value: 3, desc: 'How many bays', widget: 'slider', min: 1, step: 1, max: 6 },
    { name: 'dims', type: 'vector', value: [10, 20.5], desc: '', widget: 'vector', min: 0, max: 200 }] });
  assert.deepEqual(look.params.map((p) => [p.name, p.widget]), [['style', 'select'], ['bold', 'check']]);
  assert.deepEqual(look.params[0].options, [{ value: 'a', label: 'Plain' }, { value: 'b', label: 'b' }]);
});

test('the real model is read, and each default survives its own limits', () => {
  assert.ok(Object.keys(params).length > 100);
  for (const p of Object.values(params)) assert.ok(same(clampValue(p, p.value), p.value), `${p.name}: ${p.value} -> ${clampValue(p, p.value)}`);
});

test('no number typed leaves the range of any parameter of the model', () => {
  for (const p of Object.values(params).filter((x) => x.widget === 'slider')) {
    for (const v of [-1e6, p.min, p.max, 1e6, (p.min + p.max) / 2 + 0.013]) {
      const y = clampValue(p, v);
      assert.ok(y >= p.min && y <= p.max, `${p.name}: ${v} -> ${y}, out of ${p.min}..${p.max}`);
    }
  }
});

test('a number is rounded to its step without going over the maximum', () => {
  assert.equal(clampValue(number(1, 0, 0.5, 4), 1.3), 1.5);
  assert.equal(clampValue(number(1, 0, 3, 10), 10), 9);
  assert.equal(clampValue(number(1, 1, 4, 8), 8), 5);
  assert.equal(clampValue(number(0, 0, 0.1, 0.3), 0.3), 0.3);
  assert.equal(clampValue(number(0, -5, 1, 5), -9), -5);
});

test('what cannot be used falls back to the default', () => {
  assert.equal(clampValue(number(2, 0, 1, 5), 'abc'), 2);
  const vector = { type: 'vector', value: [1, 2], min: 0, max: 10 };
  assert.deepEqual(clampValue(vector, [5, 99]), [5, 10]);
  assert.deepEqual(clampValue(vector, [5]), [1, 2]);
  assert.deepEqual(clampValue(vector, [5, NaN]), [1, 2]);
  const choice = { type: 'string', value: 'kvm', options: [{ value: 'kvm' }, { value: 'pi' }] };
  assert.equal(clampValue(choice, 'nope'), 'kvm');
  assert.equal(clampValue(choice, 'pi:pi5+pi4'), 'pi:pi5+pi4');
});

test('a text cannot leave its quotes in the OpenSCAD command', () => {
  assert.equal(scadLiteral({ type: 'string' }, 'a"; cube(1); x="\\'), '"a\\"; cube(1); x=\\"\\\\"');
  assert.equal(scadLiteral({ type: 'vector' }, [1, 2]), '[1,2]');
  assert.equal(scadLiteral({ type: 'bool' }, false), 'false');
});

test('every preset of the model is within its limits', () => {
  const { parameterSets } = JSON.parse(readFileSync(new URL('../../src/bay2rack.json', import.meta.url), 'utf8'));
  assert.ok(Object.keys(parameterSets).length);
  for (const [name, set] of Object.entries(parameterSets)) for (const [k, s] of Object.entries(set)) {
    if (!params[k]) continue;
    const v = fromPreset(params[k], s);
    assert.ok(same(clampValue(params[k], v), v), `${name}: ${k} = ${s}`);
  }
  assert.equal(humanize('fan_guard'), 'Fan guard');
});
