import './page.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseCustomizer } from '../src/customizer.js';

const { S } = await import('../src/state.js');
const { calc, fanU, modItems, modU, placeMods, splitList, trayFits, zoneList } = await import('../src/model.js');
const scad = readFileSync(new URL('../../src/bay2rack.scad', import.meta.url), 'utf8');
S.defaults = Object.fromEntries(parseCustomizer(scad).flatMap((s) => s.params).map((p) => [p.name, p.value]));
S.values = { ...S.defaults };
const v = (x) => ({ ...S.defaults, ...x });

test('more bays never give fewer units, and what is left is less than one', () => {
  let last = 0;
  for (let bays = 1; bays <= 9; bays++) {
    const c = calc(v({ bays, units_override: 0, fit: 'flush', front_style: 'flush' }));
    assert.ok(c.units >= last && c.units <= bays);
    assert.ok(c.spare >= -0.001 && c.spare < 44.45, `${bays}: ${c.spare}`);
    last = c.units;
  }
});

test('the modules fill the units exactly, from the top', () => {
  for (const [list, units] of [['', 3], ['vent', 3], ['fan120,vent', 3], ['fan120,vent', 4], ['vent,fan80', 2], ['vent,vent,vent', 1]]) {
    const placed = placeMods(v({ rack_modules: list }), units);
    assert.equal(placed.reduce((n, p) => n + p.u, 0), units, list);
    placed.reduce((top, p) => { assert.equal(p.top, top); return top + p.u; }, 0);
  }
  assert.deepEqual(placeMods(v({ rack_modules: 'vent,fan80' }), 2).map((p) => p.m), ['vent', 'blank']);
});

test('a fan takes the units it needs', () => {
  assert.deepEqual(['fan40', 'fan60', 'fan80', 'fan92', 'fan120'].map((f) => fanU(f)), [1, 2, 2, 3, 3]);
  assert.equal(modU('piblade:pi5+pi5'), 2);
  assert.equal(modU('kvm:jet'), 1);
});

test('the boxes of a tray are read from the list or from the settings', () => {
  assert.deepEqual(modItems('kvm:jet+nano'), ['jet', 'nano']);
  assert.deepEqual(modItems('pi', v({ pi_boards: 'pi4+zero' })), ['pi4', 'zero']);
  assert.deepEqual(modItems('vent'), []);
  assert.deepEqual(splitList(' a, ,b '), ['a', 'b']);
});

test('a tray says when its boxes do not fit', () => {
  assert.equal(trayFits('pi', ['pi5', 'pi4'], v()), true);
  assert.equal(trayFits('pi', ['pi5', 'pi4', 'pi3'], v()), false);
  assert.equal(trayFits('kvm', ['jet', 'nano'], v()), true);
  assert.equal(trayFits('kvm', ['jet', 'jet', 'jet'], v()), false);
});

test('a split strip shares out all of its height', () => {
  const x = v({ bays: 4, spare_pos: 'split', spare_split: 0.3, min_spare: 1 });
  const c = calc(x);
  assert.ok(c.hasSpare);
  const zones = zoneList(x, c);
  assert.equal(zones.length, 2);
  assert.ok(Math.abs(zones[0][1] + zones[1][1] - c.spare) < 1e-9);
});
