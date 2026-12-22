// The editor's column: its tabs, the steps of the one that is open, and the bar at its foot. What the steps are comes
// from the product (product.steps): [{ key, tab, fold, summary, target, owns, body }] - target: the parts of the build it
// changes, outlined in the 3D view while the pointer is over it; owns: the kind of part that opens it when it is clicked
// in the 3D view.
import { product } from './product.js';
import { t } from './i18n.js';
import { $, CALM, h } from './dom.js';
import { S, UI, saveUI } from './state.js';
import { viewer } from './engine.js';
import { step, foldStep } from './widgets.js';

const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const OUT = 'out';                                        // the core's own tab: the files and the lists
const tabs = () => [...product.tabs, OUT];
const openTab = () => (tabs().includes(UI.tab) ? UI.tab : tabs()[0]);

// ---------------------------------------------------------------- tabs
function renderTabList() {
  const box = $('#panelTabs');
  const open = openTab();
  if (box.childElementCount !== tabs().length + 1) {
    box.replaceChildren(...tabs().map((k) => h('button', { type: 'button', role: 'tab', id: 'tab-' + k, dataset: { tab: k }, 'aria-controls': 'panelBody',
      onclick: () => showTab(k) })), h('span', { className: 'tab-line', 'aria-hidden': 'true' }));
    box.addEventListener('keydown', onTabKey);
  }
  for (const b of box.querySelectorAll('[role="tab"]')) {
    b.textContent = t('tab_' + b.dataset.tab);
    b.setAttribute('aria-selected', String(b.dataset.tab === open));
    b.tabIndex = b.dataset.tab === open ? 0 : -1;
  }
  placeLine();
}
// (the line under the open tab: moved with a transform, it slides from one to the next)
export function placeLine() {
  const b = $('#tab-' + openTab()), line = $('.tab-line');
  if (!b || !line) return;
  line.style.transform = `translateX(${b.offsetLeft}px) scaleX(${b.offsetWidth})`;
}
function onTabKey(e) {
  const all = tabs(), i = all.indexOf(openTab());
  const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key];
  if (to == null) return;
  e.preventDefault();
  showTab(all[(to + all.length) % all.length]);
  $('#tab-' + openTab()).focus({ preventScroll: true });
}
export function showTab(key) {
  const was = tabs().indexOf(openTab()), now = tabs().indexOf(key);
  if (was === now) return;
  UI.tab = key;
  saveUI();
  renderSteps();
  // the new tab from its top: if the column was scrolled past it, back to where it begins
  const panel = $('.panel'), top = panel.getBoundingClientRect().top - $('.panel-head').getBoundingClientRect().top;
  if (top < -1) scrollBy({ top, behavior: 'instant' });
  if (!CALM.matches) $('#panelBody').animate([{ opacity: 0, transform: `translateX(${now > was ? 14 : -14}px)` }, { opacity: 1, transform: 'none' }],
    { duration: 220, easing: EASE });
}

// ---------------------------------------------------------------- the steps
let current = [];
export function renderSteps() {
  const box = $('#steps');
  if (!pointing) wirePointing(box);
  S.notes = [];
  current = product.steps(S.values);
  const open = openTab();
  const list = current.filter((s) => s.tab === open).map((s) => (s.fold ? foldStep(s.key, s.summary, s.body()) : step(s.key, s.body())));
  glide(box, () => box.replaceChildren(...list));
  for (const el of document.querySelectorAll('#panelBody > [data-tab]')) el.hidden = el.dataset.tab !== open;
  $('#panelBody').setAttribute('aria-labelledby', 'tab-' + open);
  renderTabList();
  renderDock();
}

// the bar at the foot: how many pieces, whether it all fits, and the kit
let shownPieces = null;
export function renderDock() {
  const n = product.pieces(S.values, false).reduce((a, f) => a + f.qty, 0);
  const count = $('#pieceCount'), fits = $('#fits');
  count.textContent = t('pieces', { n });
  if (shownPieces != null && shownPieces !== n && !CALM.matches)
    count.animate([{ transform: `translateY(${n > shownPieces ? 8 : -8}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: EASE });
  shownPieces = n;
  const bad = S.warnings;
  fits.className = bad ? 'fits bad' : 'fits';
  fits.textContent = bad ? t(bad === 1 ? 'warnOne' : 'warnMany', { n: bad }) : t('allGood');
}

// The steps glide to their new places and the new ones fade in, instead of the whole list jumping; the mark of a
// segmented choice slides from the old one to the new. Only transform and opacity move (the compositor does it).
const thumbs = (box) => new Map([...box.querySelectorAll('.seg')].map((s) => {
  const on = s.querySelector('.active');
  return [s.dataset.seg, on && [on.offsetLeft, on.offsetTop, on.offsetWidth]];
}));
function glide(box, draw) {
  if (CALM.matches || document.hidden || !box.children.length) { draw(); return; }
  const before = new Map([...box.children].map((el) => [el.dataset.key, el.offsetTop]));
  const marks = thumbs(box);
  draw();
  const same = [...box.children].some((el) => before.has(el.dataset.key));
  if (!same) return;                                      // (another tab: it comes in as one)
  for (const el of box.children) {
    const was = before.get(el.dataset.key);
    if (was == null) el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
    else if (Math.abs(was - el.offsetTop) > 1)
      el.animate([{ transform: `translateY(${was - el.offsetTop}px)` }, { transform: 'none' }], { duration: 260, easing: EASE });
  }
  for (const s of box.querySelectorAll('.seg')) {
    const on = s.querySelector('.active'), was = marks.get(s.dataset.seg);
    if (!on || !was || was[1] !== on.offsetTop || was[0] === on.offsetLeft) continue;
    on.animate([{ transform: `translateX(${was[0] - on.offsetLeft}px) scaleX(${was[2] / on.offsetWidth})` }, { transform: 'none' }],
      { duration: 240, easing: EASE, pseudoElement: '::before' });
  }
}

// ---------------------------------------------------------------- the part a step edits
// a row with its own part (data-hl, set by the product: a rack unit...; empty = none), else its step's
function targetOf(el) {
  const own = el?.closest?.('[data-hl]');
  if (own) return own.dataset.hl ? own.dataset.hl.split(' ') : null;
  const key = el?.closest?.('#steps > [data-key]')?.dataset.key;
  return (key && current.find((s) => s.key === key)?.target) || null;
}

// The pointer over a step (or the keyboard focus in it) outlines its part in the 3D view; a tap shows it for a
// moment. The steps are drawn again on every change, so this listens on the box that holds them.
let pointing = false;
function wirePointing(box) {
  pointing = true;
  let hover = null, focus = null, touch = null, touchTimer = 0, touchAt = -1e9, timer = 0;
  // (a focus that moves, or a redraw that puts it back, sends out + in: show only where it ends up)
  const apply = () => { clearTimeout(timer); timer = setTimeout(() => viewer?.point(touch ?? hover ?? focus), 0); };
  box.addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch') { hover = targetOf(e.target); apply(); } });
  box.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'touch' && !box.contains(e.relatedTarget)) { hover = null; apply(); }
  });
  // a tap (not a scroll: that ends in pointercancel): about a second, then it fades
  box.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'touch') return;
    touchAt = performance.now();
    touch = targetOf(e.target);
    clearTimeout(touchTimer);
    touchTimer = setTimeout(() => { touch = null; apply(); }, 1000);
    apply();
  });
  // the keyboard's focus (a click focuses a button too, and a tap: the pointer already says where it is)
  box.addEventListener('focusin', (e) => {
    focus = e.target.matches(':focus-visible') && performance.now() - touchAt > 800 ? targetOf(e.target) : null;
    apply();
  });
  box.addEventListener('focusout', () => { focus = null; apply(); });
  // where the last change was made, for the flare when its result lands (edit.js, render.js)
  const from = (e) => { S.editFrom = { target: targetOf(e.target), at: performance.now() }; };
  for (const ev of ['pointerdown', 'keydown', 'click', 'input', 'change']) box.addEventListener(ev, from, true);
}

// The other way round: a part clicked in the 3D view opens the step that changes it, and lights its row up.
export function revealPart(part) {
  const kind = part.split(':')[0];
  const owner = current.find((s) => s.owns === kind);
  if (!owner) return;
  showTab(owner.tab);
  const own = [...document.querySelectorAll('#steps [data-hl]')].find((e) => e.dataset.hl === part);
  const row = own ?? $(`#steps > [data-key="${owner.key}"]`);
  if (!row) return;
  if (row.tagName === 'DETAILS') row.open = true;
  row.scrollIntoView({ block: 'center', behavior: CALM.matches ? 'auto' : 'smooth' });
  row.classList.remove('lit');
  void row.offsetWidth;                                   // (the same row twice: its light starts again)
  row.classList.add('lit');
}
