// Changing the settings: every change, undo / redo, and drawing what depends on them again.
import { clampValue } from './customizer.js';
import { product } from './product.js';
import { $ } from './dom.js';
import { S } from './state.js';
import { startEngine } from './engine.js';
import { renderSteps } from './steps.js';
import { renderTabs } from './tabs.js';
import { syncAdvanced } from './params.js';
import { renderSaved } from './saved.js';
import { writeHash, readHash } from './hash.js';
import { schedule } from './render.js';

const KEPT = 60;                                          // how many changes undo goes back
const past = [];
const future = [];
const snapshot = () => ({ ...S.values });
function remember() {
  past.push(snapshot());
  if (past.length > KEPT) past.shift();
  future.length = 0;
}
function restore(v) {
  S.values = { ...v };
  refresh();
  schedule(0);
}
export function undo() { if (past.length) { future.push(snapshot()); restore(past.pop()); } }
export function redo() { if (future.length) { past.push(snapshot()); restore(future.pop()); } }

// every value that comes in (steps, the full form, a link) stays inside its parameter's range
const clamped = (patch) => Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, S.params[k] ? clampValue(S.params[k], v) : v]));
export function update(patch) {
  startEngine();
  remember();
  // a change made in a step (just now, in the same event): its part flares in the 3D view when the result lands
  const from = S.editFrom;
  S.pulse = from && performance.now() - from.at < 1000 ? from.target : null;
  S.editFrom = null;
  Object.assign(S.values, clamped(patch));
  product.normalize?.(S.values, patch);                   // (a choice another one made impossible moves to one that works)
  refresh();
  schedule();
}
// a ready-made build: what any of them sets goes back to its default, then this one's (your case, screws and view stay)
export function loadBuild(key) {
  const reset = Object.fromEntries(product.buildKeys.filter((k) => k in S.defaults).map((k) => [k, S.defaults[k]]));
  update({ ...reset, ...product.builds[key], part: 'assembly' });
}
// the settings of a link or a saved build: one undo step, like any change
export function loadLink(hash) {
  startEngine();
  remember();
  S.values = { ...S.defaults };
  readHash(hash);
  refresh();
  schedule(0);
}

export function refresh() {
  const focus = focusPath();
  // one part failing (a hand-written link with something odd in it) must not leave the rest out of date
  for (const f of [renderSteps, renderTabs, syncAdvanced, renderSaved, writeHash]) {
    try { f(); } catch (e) { console.error(e); }
  }
  restoreFocus(focus);
  $('#undo').disabled = !past.length;
  $('#redo').disabled = !future.length;
}
// where the focus is inside the steps or the view's bar, as child indexes, to put it back after they are drawn again
function focusPath() {
  const el = document.activeElement;
  const box = el?.closest?.('#steps, #tabs');
  if (!box || el === box) return null;
  const path = [];
  for (let n = el; n !== box; n = n.parentElement) path.unshift([...n.parentElement.children].indexOf(n));
  return { box: '#' + box.id, path, tag: el.tagName, type: el.type };
}
function restoreFocus(f) {
  if (!f) return;
  let n = $(f.box);
  for (const i of f.path) n = n?.children[i];
  if (n && n.tagName === f.tag && n.type === f.type) n.focus({ preventScroll: true });
}
