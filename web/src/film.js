// The scroll film: the frames of scripts/blender/scroll.py, one drawn per step of the scroll (forwards and
// backwards), and the texts of the page coming in at their frames. Without it (reduced motion, data saving, no
// frames) the section is a plain page: a still and the same texts, one after another.
//
// The frames come in tiers (film.json "sizes", each with its role):
//   base   every 4th frame, small: on every device, coarse first, so the whole film scrubs almost at once
//   fine   every frame, 1600 px: wide screens without touch, only around the scroll position (ahead of the way it
//          goes) and only while the film is on screen - a visitor who never scrolls it downloads a first stretch
//          and no more; each one replaces the base picture of its frame as it arrives
//   sharp  every 2nd frame, 2560 px: big screens, only where the scroll RESTS (the key frame there and its
//          neighbours, a dozen at most kept)
// One scheduler, six requests at a time.
//
// A touch screen (a phone) cannot keep a film of decoded pictures, and a picture decoded at the moment it is drawn
// makes the scroll stutter. It has a reel instead (makeReel): the files of one set are kept as they came (a few MB),
// only the pictures around the scroll position are decoded (off the page's thread, cut to what the screen shows),
// ahead of the way the scroll goes, and one in every few along the whole film. Held upright it takes the "tall" set:
// the slice of the picture a phone shows, with twice the frames. Where the scroll rests, the fine picture of that
// frame.
//
// At its end the film turns into the configurator: the film itself builds the PC again from the kit on the table
// (rendered, like the rest), and a coda (a little more scroll after the last frame) closes the picture into the
// shape of the workbench, its 3D view and its steps column. The configurator is right under the stage, its 3D view
// where the coda's window is: there the film gives way to it.
// (LIVE: the old way, the kit turned 3D on the stage and the scroll building the PC in the 3D view - assemble.js. Off:
// it waited on the 3D view, and a slow one held the page on a still picture.)
const LIVE = false;
import './css/film-extra.css';
import { $, BASE, CALM, NARROW, S, afterFrame, atRest as quiet, stillInput } from './state.js';
import { viewer, startEngine, startViewer, fetchFirst } from './engine.js';
import { glAhead } from './gl-ahead.js';
import { bars, barsFilm, barsFrame, studio } from './bars.js';
import { sfx, softly, drift, audible, setSound, soundOn } from './sound.js';
import { t } from './i18n.js';

const pad = (n) => String(n).padStart(4, '0');
// No film (the plain page: a still and the texts): reduced motion, data saving, a slow network (a film is a few MB of
// pictures), or a screen too short for a stage (a page zoomed to 400 %)
const SLOW = ['slow-2g', '2g', '3g'];
const noFilm = () => CALM.matches || !!navigator.connection?.saveData || SLOW.includes(navigator.connection?.effectiveType);
// (too short only for now - a tab opened in a pane not laid out yet, a window made taller: the film starts then)
const SHORT = matchMedia('(max-height: 300px)');
// film.json: written into the page by the build (vite.config.js), so the film needs no request before its first
// pictures; asked for only where it is not (the dev server without frames, an old page)
const filmMeta = (() => {
  if (noFilm()) return Promise.resolve(null);
  try {
    const j = JSON.parse(document.getElementById('filmMeta')?.textContent ?? '');
    if (j?.sizes?.length) return Promise.resolve(j);
  } catch { /* (not in the page) */ }
  return fetch(BASE + 'scroll/film.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
})();
// a reload, or back to this page: where it was, kept by the film (see the end of startFilm)
const back = (() => { try { const f = history.state?.film; return f && Number.isFinite(f.y) ? f : null; } catch { return null; } })();
// (a quiet moment of the page: its idle time, or a moment anyway)
const idle = window.requestIdleCallback ? (f, o) => requestIdleCallback(f, o) : (f) => setTimeout(f, 200);
// a 2D context that scales pictures as well as it can (the default is the fastest: softer, and jagged going down).
// Set again after every resize of its canvas, which puts its settings back.
const smoothly = (g) => { if (g) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; } return g; };
const themeNow = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

// Touch devices (phones, tablets; iOS Safari above all) keep every decoded frame in a small memory budget and reload
// the tab when it runs out. There the film takes the largest set that still gives FEW frames within PIXELS, and skips
// frames of it if it must: about 256 MB of decoded pictures, as many frames as the phone set had before.
// (a laptop with a touch screen has a fine pointer first: it is a desktop)
const TOUCH = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && !matchMedia('(pointer: fine)').matches);
const PIXELS = 64e6, FEW = 100;
const REEL_PIXELS = 26e6;       // the reel of a touch screen: decoded pictures at a time (about 100 MB)
const DECODES = 4;              // ...and pictures being decoded at a time
const REEL_FETCHES = 10;        // ...and files on their way
const area = (sz) => (sz.w || 1600) * (sz.h || 900);
// the canvas never holds more than this: a 4K screen's worth (at 2x it would be 33 Mpx to fill per frame); a touch
// screen half of it (its memory is the reel's)
const CANVAS_MAX = 8.3e6, TOUCH_CANVAS_MAX = 4.2e6;
const IN_FLIGHT = 6;            // requests at a time
const FINE_FROM = 1100;         // device px across the canvas from which the fine set loads
const SHARP_FROM = 1700;        // ...and the sharp one, where the scroll rests
const SHARP_KEEP = 12;          // sharp pictures kept (the farthest goes)
const SHARP_NEAR = 6;           // ...and asked for ahead of the scroll, on a canvas wider than the fine set (2 behind)
const FAST_MS = 220;            // a picture in in less than this (on average): a fast network, the fine set comes early
const REST_MS = 200;
// the fine pictures asked for around the scroll position: ahead of the way it goes, behind it, and before the first
// scroll (the film may never be played)
const FINE_AHEAD = 140, FINE_BEHIND = 40, FINE_FIRST = 36;
// The order things load in: the film's pictures first (all of the set it plays), then the 3D view and the build made
// ahead (it needs no engine), and the configurator's engine (11 MB, there for the visitor's own builds) only once the
// build is on screen or the visitor is in the configurator - nothing heavy ever fights the film for the network. A
// visitor already this far into the film has the 3D view started anyway (VIEW_AT), the pictures in or not.
const VIEW_AT = 0.3;

// pageReady: the page all there (main.js: the configurator and the builds laid out) - what restores the place of a
// reload waits for it, the film itself does not
export async function startFilm(pageReady = Promise.resolve()) {
  const root = $('#film');
  if (!root) return;
  const still = root.querySelector('.film-still');
  // the still of the theme in use (the page's script in its head chose it: index.html; the light theme has its own film)
  const stillV = /\?v=\w+/.exec(still?.getAttribute('src') ?? '')?.[0] ?? '';   // (the page's version of it: one download)
  // (its other sizes - the page's srcset, index.html: a phone or a big screen takes a larger one - of that theme too)
  const showStill = (dir) => {
    const src = `${BASE}scroll/${themeNow()}/${dir}/0001.webp${stillV}`;
    if (!still) return;
    const set = still.getAttribute('srcset')?.replace(/\/scroll\/(dark|light)\//g, `/scroll/${themeNow()}/`);
    if (set && set !== still.getAttribute('srcset')) { still.srcset = set; still.ok = false; }
    if (still.src !== src) { still.src = src; still.ok = false; }
  };
  const plain = () => {
    root.classList.add('plain');
    showStill('960');
    // (the place kept by a film that ran before - motion allowed then: this page has another length; the configurator
    // if the visitor was in it, else that place as near as it is)
    if (back) pageReady.then(() => {
      try { history.scrollRestoration = 'auto'; } catch { /* (old browser) */ }
      if (back.built) $('#configurator')?.scrollIntoView({ behavior: 'instant' });
      else scrollTo({ top: back.y, behavior: 'instant' });
    });
    // (a link with a build in it - shared, or a build's own page: the configurator with it, not the film's top)
    else if (/=/.test(location.hash)) pageReady.then(() => $('#configurator')?.scrollIntoView({ behavior: 'instant' }));
    const mo = new MutationObserver(() => showStill('960'));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return mo;
  };
  if (noFilm()) { plain(); return; }
  if (SHORT.matches) {
    const mo = plain();
    const tall = () => {
      if (SHORT.matches) return;
      SHORT.removeEventListener('change', tall);
      mo.disconnect();
      root.classList.remove('plain');
      startFilm(pageReady);
    };
    SHORT.addEventListener('change', tall);
    return;
  }
  // (the frames are kept by the browser for a long time, under the version film.json gives them: never kept itself)
  const meta = await filmMeta;
  const canvas = $('#filmCanvas');
  const ctx = smoothly(canvas?.getContext('2d', { alpha: false }));
  if (!meta?.sizes?.length || !ctx) { plain(); return; }
  S.filmLoads = true;                                       // (the film says when the 3D and the engine start: main.js)

  // ---------------------------------------------------------------- the tiers
  const roleOf = (sz) => sz.role ?? (sz.step === 1 ? 'fine' : 'base');
  const framesOf = (sz) => Math.floor((meta.frames - 1) / sz.step) + 1;
  const last = meta.frames - 1;                             // film frames are 0..last
  const sharpSz = meta.sizes.find((sz) => roleOf(sz) === 'sharp') ?? null;
  const fineSz = meta.sizes.find((sz) => roleOf(sz) === 'fine') ?? null;
  const tallSz = meta.sizes.find((sz) => roleOf(sz) === 'tall') ?? null;
  const plainSz = meta.sizes.find((sz) => roleOf(sz) === 'base') ?? fineSz ?? meta.sizes[0];
  let baseSz = plainSz;
  let skip = 1;
  // a touch screen plays from a reel of decoded pictures (below); without createImageBitmap, the pictures as before
  let useReel = TOUCH && typeof createImageBitmap === 'function' && typeof fetch === 'function';
  let reel = null, reelKey = '';
  if (TOUCH) {
    // largest first: the first set that still has FEW frames inside the budget, else the smallest
    const sets = meta.sizes.filter((sz) => ['base', 'fine'].includes(roleOf(sz))).sort((a, b) => area(b) - area(a));
    const fits = (sz) => Math.min(framesOf(sz), Math.floor(PIXELS / area(sz))) >= FEW;
    baseSz = sets.find(fits) ?? sets.at(-1);
    skip = Math.max(1, Math.ceil(framesOf(baseSz) / Math.floor(PIXELS / area(baseSz))));
  }
  const tiers = {
    base: { sz: baseSz, skip, step: baseSz.step * skip, n: Math.floor(last / (baseSz.step * skip)) + 1 },
    fine: !TOUCH && fineSz && fineSz !== baseSz ? { sz: fineSz, skip: 1, step: fineSz.step, n: framesOf(fineSz) } : null,
    sharp: !TOUCH && sharpSz ? { sz: sharpSz, skip: 1, step: sharpSz.step, n: framesOf(sharpSz) } : null,
  };
  let fineOn = false, sharpOn = false;                      // (fit() decides, by the size of the canvas)
  // (a canvas wider than the fine set: the sharp pictures around the scroll position too, not only where it rests)
  let sharpNear = false;
  // the largest pictures of all (a touch screen's canvas is as sharp as they are: the reel's are drawn up to it, and
  // where the scroll rests it gets one of them)
  const bigSz = [...meta.sizes].sort((a, b) => area(b) - area(a))[0];
  let loadMs = 0;                                           // (how long a picture takes to come in, on average: fast())
  const fast = () => (loadMs ? loadMs < FAST_MS : (navigator.connection?.downlink ?? 0) >= 8);
  // the page's still is the first frame of a set no wider than it (one download: index.html asked for it before the
  // film), so the film waits for it before it asks for anything (a moment: it was asked for first)
  let stillWait = !!still && !still.complete;
  if (stillWait) {
    const go = () => { if (stillWait) { stillWait = false; pump(); } };
    still.addEventListener('load', go, { once: true });
    still.addEventListener('error', go, { once: true });
    setTimeout(go, 2500);
  }
  showStill(baseSz.dir);
  // a set coarse first (every 64th, 32nd...): the whole film scrubs after the first pass and gets finer after
  const coarseFirst = (n) => {
    const order = [], queued = new Set();
    for (let s = 64; s >= 1; s /= 2)
      for (let i = 0; i < n; i += s) if (!queued.has(i)) { queued.add(i); order.push(i); }
    return order;
  };
  const order = coarseFirst(tiers.base.n);
  const ver = meta.v ? `?v=${meta.v}` : '';
  const url = (th, t, i) => `${BASE}scroll/${th}/${t.sz.dir}/${pad(i * t.skip + 1)}.webp${ver}`;

  const sets = {};
  // the film's pictures all in (or failed): the 3D view may start (see the end)
  let filmIn = null;
  const loaded = new Promise((ok) => { filmIn = ok; });
  let theme = themeNow();
  let cur = 0, target = 0, running = false, shownIm = null;
  let kc = 0, codaT = 0;                                    // the coda: 0 film, 1 workbench
  let ka = 0, asmT = 0;                                     // ...and the build in it: 0 the kit on the table, 1 the PC
  let resting = false, restKey = -1, restTimer = 0, visible = true;
  let engaged = false, booted = false, fineAt = -1, fineDir = 1;   // (the fine set: see nextJob)
  let playedOk = null;
  const played = new Promise((ok) => { playedOk = ok; });   // (the visitor's first scroll of the film)
  let merged = false;                                       // the configurator over the stage (see the end)
  let built = false, rested = 0, touching = 0;              // (the PC built once: its stretch gone, see the end)
  let auto = null;                                          // (the build playing itself: see the end)
  let subject = { x: 0.5, y: 0.5 };                         // where the subject of the drawn frame is (canvas fractions)
  const inflight = new Set();
  // each text of the page and the frames it belongs to (film.json has them, in the order of the page)
  const beats = [...root.querySelectorAll('.beat')].map((el, i) => ({ el, from: meta.beats[i]?.from ?? 0, to: meta.beats[i]?.to ?? 0, on: el.classList.contains('on') }));
  // (the links of a text not on screen are out of the keyboard's way: a Tab from the first text's keys goes on to the
  // configurator, not down the film to the last text's key)
  const reach = (b) => { for (const a of b.el.querySelectorAll('a, button')) a.tabIndex = b.on ? 0 : -1; };
  beats.forEach(reach);
  const bar = $('#filmBar');
  const stage = root.querySelector('.film-stage');

  const setOf = (th) => (sets[th] ??= { baseIn: 0, base: new Array(tiers.base.n), fine: tiers.fine ? new Array(tiers.fine.n) : [], fineLeft: tiers.fine?.n ?? 0, sharp: new Map(), next: 0 });

  // ---------------------------------------------------------------- touch screens: the reel
  // sz: the set it plays; cropOf(frame) -> [x, w] the slice of a picture the screen shows (null: all of it);
  // old: the reel it replaces (the same set, another slice: its files are kept)
  let cropOk = true, reelFails = 0;
  function makeReel(th, sz, cropOf, old) {
    const n = framesOf(sz), step = sz.step;
    const wide = cropOf ? cropOf(0)[1] : sz.w;
    // (the budget less the canvas and the picture where the scroll rests, about as big as the canvas: a 3x phone's
    // are a few Mpx each)
    const spare = Math.max(REEL_PIXELS / 2, REEL_PIXELS - 2 * canvas.width * canvas.height);
    const room = Math.max(24, Math.floor(spare / (wide * sz.h)));
    // one in `every` along the whole film stays decoded (a fling, a jump); the rest of the room goes around the
    // scroll position: `half` behind, `half` twice ahead (and as much kept the other way, for a scroll that turns)
    let every = 1;
    while (Math.ceil(n / every) > room * 0.4) every *= 2;
    const half = Math.max(3, Math.floor((room - Math.ceil(n / every)) / 4));
    const blobs = old?.sz === sz && old.th === th ? old.blobs : new Array(n);
    const maps = new Map(), decoding = new Set(), files = coarseFirst(n);
    let next = 0, fetching = 0, dead = false, at = Math.min(n - 1, Math.max(0, Math.round(cur / step))), dir = 1;
    // until the film is played, one file in every 8 (the first ones of coarseFirst) and those around the start: a
    // phone that never scrolls it does not download its whole reel
    const sample = Math.floor((n - 1) / 8) + 1;
    const asked = new Set();
    let got = blobs.filter(Boolean).length;
    let still = null, stillAsk = 0;                       // the fine picture of the frame the scroll rests on
    // The scroll's own speed in pictures: faster than they can be decoded (or than a screen shows them), one in `stride`
    // is taken, as many of them as before and so that much further ahead - every one in turn came late, and the film
    // stood still under the finger
    let stride = 1, rate = 0, atT = 0, took = 25;            // (took: ms a picture takes to decode)
    const reach = (i, back, fwd) => i % stride === 0 && (i - at) * dir >= -back * stride && (i - at) * dir <= fwd * stride;
    const near = (i, k) => reach(i, half * k, half * k);
    const ahead = (i) => reach(i, half, half * 2);
    const speed = (moved) => {
      const now = performance.now(), dt = now - atT;
      atT = now;
      rate = dt > 250 ? 0 : rate * 0.7 + 0.3 * moved / Math.max(4, dt) * 1000;
      const can = Math.min(60, (DECODES * 1000) / took);
      let s = 1;
      while (s < 16 && rate > can * s * 1.2) s *= 2;
      const was = stride;
      stride = s;
      return s !== was;
    };
    // the next file to ask for: along the way of the scroll first - one in 4 a good way ahead, then one in 2, then each
    // one close by - so what is about to be seen comes first however slow the network; then a little behind
    const want = (i) => i >= 0 && i < n && !blobs[i] && !asked.has(i);
    const nextFile = () => {
      for (const [s, far] of engaged ? [[4, 160], [2, 90], [1, 36]] : [[4, 64], [2, 40]])
        for (let k = 0; k <= far; k++) { const i = at + k * dir; if (i % s === 0 && want(i)) return i; }
      for (let k = 1; k <= 24; k++) { const i = at - k * dir; if (i % 4 === 0 && want(i)) return i; }
      return -1;
    };
    const cut = (blob, c) => (c && cropOk ? createImageBitmap(blob, c[0], 0, c[1], sz.h) : createImageBitmap(blob));
    function decode(i) {
      decoding.add(i);
      const t0 = performance.now();
      const cropped = !!cropOf && cropOk;
      cut(blobs[i], cropOf?.(i * step)).then((bmp) => {
        decoding.delete(i);
        took = took * 0.8 + 0.2 * (performance.now() - t0);
        if (dead || !(i % every === 0 || near(i, 2))) bmp.close?.();
        else {
          maps.set(i, bmp);
          // (the picture for the frame on screen, or a nearer one than what is drawn)
          if (th === theme && (Math.abs(i * step - cur) <= step * 2 || !shownIm)) kick();
        }
        feed();
      }, () => {
        decoding.delete(i);
        if (dead) return;
        // no slices on this browser: whole pictures; nothing at all: the pictures as a page has them
        if (cropped) cropOk = false;
        else if (++reelFails > 6 && !maps.size) { noReel(); return; }
        feed();
      });
    }
    function feed() {
      if (dead) return;
      // the files where the film is first (a reel made anew - the other theme - starts there), then the whole film
      const upTo = engaged ? files.length : Math.min(files.length, sample);
      if (!engaged && next >= upTo && !fetching && nextFile() < 0) filmIn();   // (the sample in: as far as it goes now)
      while (fetching < REEL_FETCHES) {
        const way = nextFile(), near = way >= 0;
        if (!near && next >= upTo) break;
        const i = near ? way : files[next++];
        if (blobs[i] || asked.has(i)) continue;
        asked.add(i);
        fetching++;
        // (the ones the screen is about to show first; the rest after whatever else the page asks for)
        fetch(`${BASE}scroll/${th}/${sz.dir}/${pad(i + 1)}.webp${ver}`, { priority: near ? 'high' : 'low' })
          .then((r) => (r.ok ? r.blob() : null)).catch(() => null).then((b) => {
            fetching--;
            asked.delete(i);
            if (b) blobs[i] = b;
            if (++got >= n) filmIn();
            feed();
          });
      }
      const ready = (i) => i >= 0 && i < n && blobs[i] && !maps.has(i) && !decoding.has(i);
      // nearest the scroll position first, the way it goes before the way it came; then the ones along the film
      for (let d = 0; d <= half * 2 * stride && decoding.size < DECODES; d++)
        for (const i of d ? [at + d * dir, at - d * dir] : [at]) if (decoding.size < DECODES && ahead(i) && ready(i)) decode(i);
      for (let i = 0; i < n && decoding.size < DECODES; i += every) if (ready(i)) decode(i);
    }
    const r = {
      th, sz, blobs, step,
      // the scroll is at film frame f, going to `to`: the pictures around it, what fell behind let go
      aim(f, to) {
        const c = Math.min(n - 1, Math.max(0, Math.round(f / step)));
        const d = to > f ? 1 : to < f ? -1 : dir;
        const paced = speed(Math.abs(c - at));
        if (c === at && d === dir && !paced) { if (engaged && next < files.length && fetching < REEL_FETCHES) feed(); return; }
        at = c; dir = d;
        for (const [i, bmp] of maps) if (i % every && !near(i, 2)) { bmp.close?.(); maps.delete(i); }
        feed();
      },
      // -> [picture, its film frame, whether the subject is in its middle (an upright cut)]
      get(f) {
        if (resting && still?.frame === Math.round(f)) return [still.bmp, still.frame, still.mid];
        const c = Math.round(f / step), mid = roleOf(sz) === 'tall' || (!!cropOf && cropOk);
        for (let d = 0; d < n; d++) {
          let b = maps.get(c - d);
          if (b) return [b, (c - d) * step, mid];
          if ((b = maps.get(c + d))) return [b, (c + d) * step, mid];
        }
        return null;
      },
      // the scroll rests on `frame`: its picture from a sharper set than the reel's (rsz: the fine one, or the
      // sharp one for a canvas taller than that), cut the same way
      rest(frame, rsz, crop) {
        if (!rsz || rsz === sz || frame % rsz.step || still?.frame === frame) return;
        const ask = ++stillAsk;
        fetch(`${BASE}scroll/${th}/${rsz.dir}/${pad(frame / rsz.step + 1)}.webp${ver}`).then((x) => (x.ok ? x.blob() : null))
          .then((b) => (b ? (crop && cropOk ? createImageBitmap(b, crop[0], 0, crop[1], rsz.h) : createImageBitmap(b)) : null))
          .then((bmp) => {
            if (!bmp) return;
            if (dead || ask !== stillAsk) { bmp.close?.(); return; }
            still?.bmp.close?.();
            still = { frame, bmp, mid: !!crop && cropOk };
            if (th === theme && resting && Math.round(cur) === frame) kick();
          }).catch(() => {});
      },
      end() {
        dead = true;
        for (const bmp of maps.values()) bmp.close?.();
        maps.clear();
        still?.bmp.close?.();
        still = null;
      },
    };
    feed();
    return r;
  }
  // the reel cannot be (no picture could be decoded): the film as a page without touch has it, within its budget
  function noReel() {
    useReel = false;
    reel?.end();
    reel = null;
    fit();
    pump();
  }

  // the next picture to ask for: the sharp ones where the film rests, the base set, then the fine one nearest the
  // scroll position
  function nextJob(s) {
    if (resting && sharpOn) for (const k of [restKey, restKey - 1, restKey + 1])
      if (k >= 0 && k < tiers.sharp.n && !s.sharp.has(k)) return ['sharp', k];
    if (resting && fineOn && visible) { const c = Math.round(cur / tiers.fine.step); if (c < tiers.fine.n && !s.fine[c]) return ['fine', c]; }
    const c = Math.min(tiers.base.n - 1, Math.round(cur / tiers.base.step));
    for (const i of [c, c + 1, c - 1]) if (i >= 0 && i < tiers.base.n && !s.base[i]) return ['base', i];
    // (a fast network: the fine pictures where the film is come in between the base set's, one in two - not only
    // after all of it)
    if (s.next < order.length && fast() && (s.flip = !s.flip)) { const j = nearJob(s); if (j) return j; }
    while (s.next < order.length) { const i = order[s.next++]; if (!s.base[i]) return ['base', i]; }
    return nearJob(s);
  }
  // the sharper pictures around the scroll position: the sharp ones (a canvas wider than the fine set, once the film
  // is played), then the fine ones, ahead of the way it goes, behind it
  function nearJob(s) {
    if (!visible) return null;
    if (sharpNear && engaged) {
      const n = tiers.sharp.n, c = Math.min(n - 1, Math.max(0, Math.round(cur / tiers.sharp.step)));
      const up = fineDir >= 0 ? SHARP_NEAR : 2, down = fineDir >= 0 ? 2 : SHARP_NEAR;
      for (let d = 0; d <= SHARP_NEAR; d++) {
        if (d <= up && c + d < n && !s.sharp.has(c + d)) return ['sharp', c + d];
        if (d && d <= down && c - d >= 0 && !s.sharp.has(c - d)) return ['sharp', c - d];
      }
    }
    if (fineOn && s.fineLeft > 0) {
      const n = tiers.fine.n, c = Math.min(n - 1, Math.max(0, Math.round(cur / tiers.fine.step)));
      const fwd = engaged ? FINE_AHEAD : FINE_FIRST, back = engaged ? FINE_BEHIND : 0;
      const up = fineDir >= 0 ? fwd : back, down = fineDir >= 0 ? back : fwd;
      for (let d = 0; d <= Math.max(up, down); d++) {
        if (d <= up && c + d < n && !s.fine[c + d]) return ['fine', c + d];
        if (d && d <= down && c - d >= 0 && !s.fine[c - d]) return ['fine', c - d];
      }
    }
    return null;
  }
  // the first frame of a set, from the page's still: if it is in, of this theme, and as wide as the set's pictures
  function fromStill(s, th, tier, t) {
    if (!still?.complete || !still.naturalWidth || !still.currentSrc.includes(`/scroll/${th}/`)) return false;
    // (its own width, from the set it is of: naturalWidth is in CSS px, a 2560 picture chosen for 2x is 1280 of them)
    const dir = /\/scroll\/\w+\/(\w+)\/0001\.webp/.exec(still.currentSrc)?.[1];
    if (!(meta.sizes.find((sz) => String(sz.dir) === dir)?.w >= t.sz.w)) return false;
    still.ok = true;
    if (tier === 'sharp') { s.sharp.set(0, still); trimSharp(s); }
    else { s[tier][0] = still; if (tier === 'fine') s.fineLeft--; }
    if (tier === 'base' && ++s.baseIn >= tiers.base.n) filmIn();
    if (th === theme) kick();
    return true;
  }
  function pump() {
    if (useReel || stillWait) return;                       // (a touch screen: the reel asks for its own)
    const s = setOf(theme), th = theme;
    while (inflight.size < IN_FLIGHT) {
      const job = nextJob(s);
      if (!job) return;
      const [tier, i] = job, t = tiers[tier];
      if (i === 0 && fromStill(s, th, tier, t)) continue;
      const im = new Image();
      const t0 = performance.now();
      im.decoding = 'async';
      const done = (ok) => {
        im.onload = im.onerror = null;
        inflight.delete(im);
        if (tier === 'base' && ++s.baseIn >= tiers.base.n) filmIn();
        if (ok) {
          im.ok = true;
          loadMs = loadMs ? loadMs * 0.8 + (performance.now() - t0) * 0.2 : performance.now() - t0;
          const frame = i * t.step;
          if (th === theme && (tier === 'sharp' && (resting || !sharpNear) ? resting && i === restKey : Math.abs(frame - cur) <= tiers.base.step * 2)) kick();
        }
        pump();
      };
      // decoded before it counts as there (off the page's thread): a picture decoded when it is first drawn holds that
      // frame up by its decode (14 ms for a sharp one, past the 16.7 ms of a frame with the draw)
      im.onload = () => (im.decode ? im.decode().then(() => done(true), () => done(true)) : done(true));
      im.onerror = () => done(false);
      im.src = url(th, t, i);
      inflight.add(im);
      if (tier === 'sharp') { s.sharp.set(i, im); trimSharp(s); }
      else { s[tier][i] = im; if (tier === 'fine') s.fineLeft--; }
    }
  }
  // a dozen sharp pictures at most (each 15 MB decoded): the farthest from where the film rests (or is) goes
  function trimSharp(s) {
    const at = resting && restKey >= 0 ? restKey : Math.round(cur / tiers.sharp.step);
    while (s.sharp.size > SHARP_KEEP) {
      let far = -1;
      for (const k of s.sharp.keys()) if (far < 0 || Math.abs(k - at) > Math.abs(far - at)) far = k;
      const im = s.sharp.get(far);
      s.sharp.delete(far);
      if (im === still) continue;                           // (the page's own: it stays as it is)
      im.onload = im.onerror = null;
      inflight.delete(im);
      im.src = '';
    }
  }

  // the slice of a picture of the set `sz` that an upright canvas shows, around the subject (-> [x, width] in the
  // picture's pixels; null: all of it)
  function sliceOf(sz, frame) {
    const cw = canvas.width, ch = canvas.height;
    if (!sz || cw / ch >= 4 / 3) return null;
    const w = Math.min(sz.w, Math.ceil(sz.h * cw / ch));
    if (w >= sz.w) return null;
    const fx = roleOf(sz) === 'tall' ? 0.5 : subjectAt(1 + frame);
    return [Math.min(sz.w - w, Math.max(0, Math.round(sz.w * fx - w / 2))), w];
  }
  // the reel for this screen, this theme: upright, the tall set (as far as it is wide enough); else the plain one
  function thread() {
    if (!useReel) return;
    const a = canvas.width / canvas.height;
    const sz = a < 4 / 3 && tallSz && a <= tallSz.w / tallSz.h + 0.01 ? tallSz : plainSz;
    const sl = sliceOf(sz, 0);
    const key = `${theme}|${sz.dir}|${sl ? sl[1] : 0}`;
    if (key === reelKey && reel) return;
    reelKey = key;
    const old = reel;
    old?.end();
    reel = makeReel(theme, sz, sl ? (frame) => sliceOf(sz, frame) : null, old);
    reel.aim(cur, target);
    shownIm = null;
  }

  // where the subject of a frame sits across the picture (the shots keep it off the side of the text): a phone
  // crops the sides, and keeps this in the middle
  const subjectAt = (frame) => meta.beats.find((b) => frame <= b.to)?.subject ?? 0.5;

  // the picture for the film frame f: the sharp one where it rests, the fine one of that frame or one within two,
  // else the nearest base one
  // (a picture of another frame than the scroll's is the film out of step with it: the nearest frame wins, and of
  // two as near, the sharper)
  function pick(f) {
    if (useReel) return reel?.get(f) ?? null;
    const s = sets[theme];
    if (!s) return null;
    if (resting && sharpOn && f === restKey * tiers.sharp.step) { const im = s.sharp.get(restKey); if (im?.ok) return [im, f]; }
    // (a canvas wider than the fine set: a sharp picture within a frame of the scroll's, rather than a softer one -
    // the sharp set has every other frame)
    if (sharpNear) {
      const c = Math.round(f / tiers.sharp.step);
      for (const d of [0, -1, 1]) {
        const im = s.sharp.get(c + d), frame = (c + d) * tiers.sharp.step;
        if (im?.ok && Math.abs(frame - f) <= 1) return [im, frame];
      }
    }
    let best = null;
    const b = s.base, c = Math.round(f / tiers.base.step);
    for (let d = 0; d < b.length; d++) {
      if (b[c - d]?.ok) { best = [b[c - d], (c - d) * tiers.base.step]; break; }
      if (b[c + d]?.ok) { best = [b[c + d], (c + d) * tiers.base.step]; break; }
    }
    if (fineOn) {
      const c = Math.round(f / tiers.fine.step);
      for (const d of [0, -1, 1, -2, 2]) {
        const im = s.fine[c + d], frame = (c + d) * tiers.fine.step;
        if (im?.ok) { if (!best || Math.abs(frame - f) <= Math.abs(best[1] - f)) best = [im, frame]; break; }
      }
    }
    return best;
  }

  // A sharper picture of the frame already on screen (the fine or the sharp one, come in where the scroll rests) fades
  // in over the softer one instead of snapping to it; another frame is drawn as it is (the film moves on).
  const FADE_MS = 260;
  let shownFrame = -1, shownMid = false, fade = null;
  function paint(im, frame, mid, alpha = 1) {
    const cw = canvas.width, ch = canvas.height;
    const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
    if (!iw || !ih) return null;
    const s = Math.max(cw / iw, ch / ih);
    const w = iw * s, hh = ih * s;
    // a screen less wide than the picture crops its sides. Tall (the text is at the foot, see the styles): the
    // subject goes to the middle. Wide: it stays as far across as the shot put it, so the text keeps its side.
    const tall = cw / ch < 4 / 3;
    const fx = subjectAt(1 + frame);
    // (a reel's upright pictures are cut around the subject already: it is in their middle)
    const px = mid ? 0.5 : fx;
    const x = Math.min(0, Math.max(cw - w, cw * (tall ? 0.5 : fx) - w * px));
    ctx.globalAlpha = alpha;
    // (a picture let go meanwhile - a reel's closed bitmap, a sharp one dropped - draws nothing)
    try { ctx.drawImage(im, x, (ch - hh) / 2, w, hh); } catch { return null; } finally { ctx.globalAlpha = 1; }
    return (x + w * px) / cw;
  }
  let swap = null;                                          // the other theme on its way: { shot, tol } (see below)
  function draw(force) {
    const got = pick(Math.round(cur));
    if (!got) { if (swap && force) paint(swap.shot, Math.round(cur), false); return; }
    const [im, frame, mid = false] = got;
    if (swap) {
      // (a picture of another moment - the first ones of a film are spread over all of it - would flash by)
      // (on a wide screen it waits a moment for the fine picture of this very frame: a base one is up to two away)
      // (and after a few seconds - a slow network - whatever it has)
      const late = performance.now() - swap.t0;
      const tol = late > 4000 ? Infinity : !useReel && fineOn && late < 1500 ? 1 : swap.tol;
      if (Math.abs(frame - Math.round(cur)) > tol) { if (force) paint(swap.shot, frame, false); return; }
      fade = { im0: swap.shot, mid0: false, t0: performance.now(), im };
      swap = null;
      shownIm = im; shownFrame = frame; shownMid = mid;
      kick();
    }
    if (fade && (fade.im !== im || force)) fade = null;     // (the film moved on, or the canvas was redone)
    if (fade) {
      const a = Math.min(1, (performance.now() - fade.t0) / FADE_MS);
      paint(fade.im0, frame, fade.mid0);
      paint(im, frame, mid, a * a * (3 - 2 * a));
      if (a >= 1) fade = null;
      return;
    }
    if (im === shownIm && !force) return;
    if (!root.classList.contains('live')) root.classList.add('live');
    // the same frame, a new picture of it (a sharper one, come in): faded in
    if (!force && shownIm && frame === shownFrame) {
      fade = { im0: shownIm, mid0: shownMid, t0: performance.now(), im };
      kick();
    } else {
      const sx = paint(im, frame, mid);
      if (sx == null) return;
      subject = { x: sx, y: 0.5 };
    }
    shownIm = im; shownFrame = frame; shownMid = mid;
    barsFrame();
  }

  let kWritten = -1, rolling = false, airing = false;
  // the picture follows the scroll with a little weight: a fifth of the way per 60th of a second, whatever the
  // screen's rate (at 120 Hz, a tenth of it per refresh: the same glide, twice the pictures)
  let lastT = 0;
  function tick(now) {
    const dt = Math.min(100, Math.max(1, now - (lastT || now - 1000 / 60)));
    lastT = now;
    const ease = 1 - Math.pow(0.8, dt / (1000 / 60));
    cur += (target - cur) * ease;
    if (Math.abs(target - cur) < 0.05) cur = target;
    const kc0 = kc;
    kc += (codaT - kc) * ease;
    if (Math.abs(codaT - kc) < 0.002) kc = codaT;
    const ka0 = ka;
    ka += (asmT - ka) * ease;
    if (Math.abs(asmT - ka) < 0.0004) ka = asmT;
    if (ka !== ka0) stage3d();
    // (the air of the scroll while the stage closes and the PC is built: as fast as they move)
    if (ka !== ka0 || kc !== kc0) { airing = true; drift((Math.abs(ka - ka0) + Math.abs(kc - kc0) * 0.5) / (dt / 1000), ka > ka0 || kc > kc0); }
    else if (airing) { airing = false; drift(0); }
    reel?.aim(cur, target);
    if (fineOn) {
      // the scroll has moved on a frame (or turned): the fine pictures around the new place
      const c = Math.round(cur / tiers.fine.step), d = Math.sign(target - cur) || fineDir;
      if (c !== fineAt || d !== fineDir) { fineAt = c; fineDir = d; pump(); }
    }
    draw(false);                                            // (the canvas redone: fit() draws it whole)
    const frame = 1 + cur;
    // only what changed is written: no style work for the page while the texts stay as they are
    for (const b of beats) {
      const on = frame >= b.from && frame <= b.to + 0.999;
      if (on !== b.on) { b.on = on; b.el.classList.toggle('on', on); reach(b); }
    }
    if (bar) bar.style.transform = `scaleX(${(cur / last).toFixed(4)})`;
    // past the first text (it has its own keys) and before the coda: the key that skips the film
    const roll = beats.length > 1 && frame > beats[0].to + 0.999 && codaT === 0 && kc === 0;
    if (roll !== rolling) { rolling = roll; root.classList.toggle('rolling', roll); }
    // the coda: eased, written only when it moves
    const k = kc * kc * (3 - 2 * kc);
    if (Math.abs(k - kWritten) > 0.0005 || (k !== kWritten && (k === 0 || k === 1))) {
      kWritten = k;
      stage.style.setProperty('--k', k.toFixed(4));
      root.classList.toggle('closing', k > 0);
    }
    if (cur !== target || kc !== codaT || ka !== asmT || fade || (swap && performance.now() - swap.t0 < 5000)) requestAnimationFrame(tick);
    else {
      running = false;
      if (airing) { airing = false; drift(0); }
      clearTimeout(restTimer);
      restTimer = setTimeout(rest, REST_MS);
    }
  }
  function kick() { if (!running) { running = true; lastT = 0; requestAnimationFrame(tick); } }

  // the scroll has stopped: the sharp key frame there (and its neighbours) on a big screen
  function rest() {
    restTimer = 0;
    if (useReel) {
      if (!reel || !visible || cur !== target || resting) return;
      const frame = Math.round(cur);
      // (the largest set's picture where the canvas is taller than the fine set's - a 3x phone: it settles on the
      // nearest frame that set has, as a big screen does - not across the edge of a text)
      const tallCanvas = bigSz !== fineSz && fineSz && canvas.height > fineSz.h * 1.05;
      if (tallCanvas && frame % bigSz.step) {
        const k = Math.min(last - (last % bigSz.step), Math.round(frame / bigSz.step) * bigSz.step);
        if (beats.every((x) => (1 + k >= x.from && 1 + k <= x.to + 0.999) === x.on)) { target = k; kick(); return; }
      }
      resting = true;
      const big = tallCanvas && !(frame % bigSz.step) ? bigSz : fineSz;
      reel.rest(frame, big, sliceOf(big, frame));
      kick();                                             // (a picture of this frame it has already)
      return;
    }
    if (!fineOn || !visible || cur !== target || resting) return;
    resting = true;
    const s = setOf(theme);
    if (sharpOn) {
      // the sharp pictures are every few frames: the film settles on the nearest of them (a frame or two, gliding)
      // so that what comes in sharper is the very frame on screen, not one beside it
      restKey = Math.min(tiers.sharp.n - 1, Math.max(0, Math.round(cur / tiers.sharp.step)));
      // (not across the edge of a text: that one stays as it is, and the frame takes its fine picture instead)
      const k = restKey * tiers.sharp.step;
      const same = beats.every((x) => (1 + k >= x.from && 1 + k <= x.to + 0.999) === x.on);
      if (!same) restKey = -1;
      else if (k !== target) { target = k; kick(); }
      else if (s.sharp.get(restKey)?.ok) kick();
    }
    pump();
  }

  // The geometry is read when something resizes, never while scrolling: a scroll only reads scrollY (no layout).
  // The stage sticks from where the film starts until its foot meets the film's; that stretch is the whole film and
  // its coda. It is measured with the stage's own height (svh, steady), not innerHeight, which on iPhone changes as
  // Safari's bars fold and unfold and would nudge the frame.
  const codaEl = root.querySelector('.film-coda'), asmEl = root.querySelector('.film-assemble');
  let filmTop = 0, span = 1, stick = 0, coda = 0, close = 0, asm = 0, stageH = 1;
  // Where the configurator begins, for the browser itself: a phone's fling ends there (scroll-snap-stop, film-extra.css
  // .snap-end). The page's own catch (arrive) only comes with the page's next moment: a phone busy with the 3D view had
  // the glide a screen or two past it by then, down in the builds.
  const stop = document.createElement('i');
  stop.className = 'film-stop';
  stop.setAttribute('aria-hidden', 'true');
  root.append(stop);
  function geometry() {
    const r = root.getBoundingClientRect();
    filmTop = r.top + scrollY;
    stick = parseFloat(getComputedStyle(stage).top) || 0;
    stageH = stage.offsetHeight;
    const all = Math.max(1, r.height - stageH);
    close = Math.min(all * 0.25, codaEl?.offsetHeight ?? 0);
    asm = LIVE ? Math.min(all * 0.35, asmEl?.offsetHeight ?? 0) : 0;
    coda = close + asm;
    span = Math.max(1, all - coda);
    stop.style.top = `${span + coda + 1 - stick}px`;        // (endY(), in the film's own place)
    // The coda closes into the configurator as it is on this screen, at this zoom: its edges, its height, its steps
    // column - measured, not worked out again here. The last text steps into that column, as small as it needs to be
    // to fit (its widest line included: a long word of the heading).
    const wb = $('.workbench'), panel = wb?.querySelector('.panel'), lastBeat = beats.at(-1)?.el;
    const set = (k, x) => (x == null ? stage.style.removeProperty(k) : stage.style.setProperty(k, x));
    const sideBySide = wb && panel && panel.offsetWidth < wb.offsetWidth * 0.7;
    if (sideBySide && lastBeat) {
      const s = stage.getBoundingClientRect(), b = wb.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(panel).paddingLeft) || 0;
      const high = Math.min(b.height, s.height);
      const w = Math.max(lastBeat.offsetWidth, ...[...lastBeat.children].map((c) => c.scrollWidth));
      set('--fr-l', `${b.left - s.left}px`);
      set('--fr-r', `${s.right - b.right}px`);
      set('--fr-t', `${(s.height - high) / 2}px`);
      set('--fr-b', `${(s.height - high) / 2}px`);
      set('--fr-col', `${panel.offsetWidth}px`);
      set('--fr-s', Math.min(1, Math.max(0.3, (panel.clientWidth - 2 * pad) / Math.max(1, w))).toFixed(4));
      set('--fr-dx', `${b.left - s.left + pad - lastBeat.offsetLeft}px`);
    } else for (const k of ['--fr-l', '--fr-r', '--fr-t', '--fr-b', '--fr-col', '--fr-s', '--fr-dx']) set(k, null);
    // (stacked: the view on top, the steps under it - the coda closes into that, as tall as the view is)
    stage.classList.toggle('stacked', !!wb && !sideBySide);
    set('--win', wb && !sideBySide && $('.viewer') ? `${$('.viewer').offsetHeight}px` : null);
    // the configurator comes up under the stage: where the stage lets go, its 3D view is where the coda's window is
    // (so the two scroll on together, one over the other, and the film can give way to it there)
    const win = root.querySelector('.film-window'), vw = $('.viewer'), build = $('#build');
    if (win && vw && build) {
      const s = stage.getBoundingClientRect();
      const wt = win.getBoundingClientRect().top - s.top, v = vw.getBoundingClientRect();
      // (the view itself, inside the viewer's frame - a phone's has a line under it: read with the viewer, before the
      // configurator is moved, or the two would be from two layouts, as far apart as it moved)
      const c = $('#view')?.getBoundingClientRect() ?? v;
      const y = wt - stage.offsetHeight - (v.top - build.getBoundingClientRect().top);
      build.style.setProperty('--merge-y', `${y.toFixed(3)}px`);
      // the 3D view's place on the stage while the PC is built: there, its size
      set('--v3-l', `${(c.left - s.left).toFixed(3)}px`);
      set('--v3-t', `${(wt + c.top - v.top).toFixed(3)}px`);
      set('--v3-w', `${c.width}px`);
      set('--v3-h', `${c.height}px`);
    }
  }
  // The window changes its width or its zoom: everything in the film is as tall as the screen, so the same scrollY
  // would be another moment of the film. The place is kept instead: how far through the film (or its coda) the page
  // was goes back on once the new sizes are known. (A phone's bars folding change only the height: nothing to do.)
  let lastY = scrollY, lastW = innerWidth, lastDpr = devicePixelRatio, keep = null;
  addEventListener('resize', () => {
    if (innerWidth === lastW && devicePixelRatio === lastDpr) return;
    lastW = innerWidth; lastDpr = devicePixelRatio;
    if (keep) return;
    const y = lastY + stick - filmTop;
    // (in the configurator, where the stage let go - a phone turned on its side and back: in it again, where the
    // stage lets go now; the page above it settles over a few frames, so for a moment each new layout puts it back)
    if (merged && Math.abs(lastY - endY()) <= 8) {
      keep = { end: true };
      requestAnimationFrame(() => requestAnimationFrame(() => { if (keep) resize(); }));
      return;
    }
    if (y <= 0 || y >= span + coda) return;                 // (not in the film: the page keeps its own place)
    keep = y <= span ? { t: y / span } : { c: (y - span) / Math.max(1, coda) };
    // (the sizes are known before the next frame is drawn; if nothing of the film changed size, they still are)
    requestAnimationFrame(() => requestAnimationFrame(() => { if (keep) resize(); }));
  });
  function measure() {
    if (keep) return;                                       // (the sizes are changing: see above)
    const prev = lastY;
    lastY = sy = scrollY;
    if (blocking && !holds()) block(false);
    if (held(prev)) {
      dispatchEvent(new Event('b2r:jump'));                // (held back, not scrolled up: the header stays away - main.js)
      scrollTo({ top: holdY(), behavior: 'instant' });
      lastY = sy = scrollY;
    }
    arrive(prev);
    const y = lastY + stick - filmTop;
    const t = Math.min(1, Math.max(0, y / span)) * last;
    // the coda closes over its first stretch (and holds a little), the PC is built over the next, then the stage
    // scrolls away
    const c = close ? Math.min(1, Math.max(0, (y - span) / (close * 0.8))) : 0;
    const a = asm ? Math.min(1, Math.max(0, (y - span - close) / asm)) : 0;
    if (t >= last * VIEW_AT) early();
    // Near the end of the film, unseen: the coda's layers (most of a screen before it, film-extra.css .nearing), then
    // the 3D view on the stage (half a screen before it: stage3d). Each is a first paint, slow, done in a frame of the
    // film rather than in the first frame of the coda or of the 3D view.
    const nearing = y >= span - stageH * 0.8;
    if (nearing !== root.classList.contains('nearing')) root.classList.toggle('nearing', nearing);
    const n3 = y >= span - stageH * 0.4;
    if (n3 !== near3d) { near3d = n3; if (assembly) stage3d(); }
    if (a > 0 && assembly && !preparing) engineSoon();
    setMerged(y >= span + coda);                       // (where the stage has let go: no sooner, by a fraction)
    if (!isFull()) atEnd = merged && Math.abs(lastY - endY()) <= 8;
    steer();
    waiting(a);
    if (t !== target) { target = t; if (booted) { engaged = true; playedOk(); } if (resting) resting = false; }
    clearTimeout(restTimer);
    if (t === cur && c === codaT && a === asmT && !running) { restTimer = setTimeout(rest, REST_MS); return; }
    codaT = c;
    asmT = a;
    kick();
  }

  // The canvas bitmap: as sharp as the screen (up to 2x) but never sharper than the largest frame it will get (more
  // pixels would only stretch the same picture, and cost a bigger fill per frame), and within CANVAS_MAX.
  let bw = 0, bh = 0, settle = 0;
  function fit() {
    const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
    if (!cssW || !cssH) return;
    // (a phone's screen is 3x: its canvas up to that, within its own budget - its frames are cut to it, see the reel)
    const dpr = Math.min(devicePixelRatio || 1, TOUCH ? 3 : 2);
    const k0 = Math.min(dpr, Math.sqrt((TOUCH ? TOUCH_CANVAS_MAX : CANVAS_MAX) / (cssW * cssH)));
    if (!useReel && tiers.fine && !fineOn && cssW * dpr > FINE_FROM) { fineOn = true; queueMicrotask(pump); }   // (once on, it stays)
    sharpOn = !useReel && !!tiers.sharp && cssW * k0 > SHARP_FROM;
    // (a reel: the largest picture where the scroll rests is the sharpest it gets)
    const top = useReel ? bigSz : (sharpOn ? tiers.sharp : fineOn ? tiers.fine : tiers.base).sz;
    const nat = top.w && top.h ? 1 / Math.max(cssW / top.w, cssH / top.h) : 2;
    const k = Math.min(k0, nat);
    const w = Math.max(1, Math.round(cssW * k)), h = Math.max(1, Math.round(cssH * k));
    if (w !== canvas.width || h !== canvas.height) {
      canvas.width = bw = w;                                // (this clears the bitmap: the frame goes back on below,
      canvas.height = bh = h;                               //  before the browser paints)
      smoothly(ctx);                                        // (...and the context's settings)
    }
    const wasNear = sharpNear;
    sharpNear = sharpOn && w > (tiers.fine ?? tiers.base).sz.w * 1.05;
    if (sharpNear && !wasNear) queueMicrotask(pump);
    thread();
    draw(true);
  }
  let endUntil = 0;
  for (const ev of ['wheel', 'touchstart', 'keydown']) addEventListener(ev, () => { endUntil = 0; }, { passive: true });
  // In a phone's configurator (it holds the screen) the page is at one place, the stage's end. All of the film is as tall
  // as the screen, so a screen that changes its height - full screen, a keyboard, a bar - moves that place: the page is
  // put back at it, or the film came back over the configurator and its keys could not be reached.
  let atEnd = false;
  const isFull = () => document.documentElement.classList.contains('view-full');
  const atHome = () => atEnd || document.documentElement.classList.contains('locked');   // (held on it: main.js)
  addEventListener('b2r:full', () => { if (!isFull()) requestAnimationFrame(() => requestAnimationFrame(resize)); });
  function resize() {
    if (atHome() && isFull()) return;                          // (the 3D view over everything: nothing under it is measured)
    const stay = atHome() && stacked.matches;
    geometry();
    if (stay && !keep && Math.abs(scrollY - endY()) > 1) {
      dispatchEvent(new Event('b2r:jump'));
      scrollTo({ top: endY(), behavior: 'instant' });
    }
    if (keep) {
      const k = keep;
      keep = null;
      if (k.end) endUntil = performance.now() + 1500;
      else scrollTo({ top: filmTop - stick + (k.t != null ? k.t * span : span + k.c * coda), behavior: 'instant' });
    }
    if (performance.now() < endUntil && Math.abs(scrollY - endY()) > 1) scrollTo({ top: endY(), behavior: 'instant' });
    measure();
    // only the height moved, by a little (the bars of a phone's browser, a keyboard): the bitmap stays, stretched to
    // cover by object-fit, and is redone once it has settled - no blank canvas between two frames
    const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
    const k = bw / Math.max(1, cssW);
    clearTimeout(settle);
    if (bw && Math.abs(cssW * k - bw) < 2 && Math.abs(cssH * k - bh) < bh * 0.2) settle = setTimeout(fit, 300);
    else fit();
  }

  root.classList.add('coda');                              // (the film gets its coda's length: see film-extra.css)
  pump();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  ro.observe(root);                                         // the film's own height (the svh of a rotated phone)
  if (beats.length) ro.observe(beats.at(-1).el);           // the last text (another language): the coda's column
  const top = $('.top');
  if (top) ro.observe(top);                                 // the header above it (where the film starts)
  if ($('.workbench')) ro.observe($('.workbench'));         // the configurator (the shape the coda closes into)
  if ($('#view')) ro.observe($('#view'));                   // ...and its 3D view (where the PC is built)
  addEventListener('scroll', measure, { passive: true });
  // no sharp pictures for a film that is not on screen
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) pump();                                    // (the fine pictures wait while the film is off screen)
    if (visible && !running) { clearTimeout(restTimer); restTimer = setTimeout(rest, REST_MS); }
  }).observe(root);
  // the keyboard: a link of a text that is not on screen yet (Tab) takes the film to that text's frames, so what has
  // the focus is always in view
  root.addEventListener('focusin', (e) => {
    const b = beats.find((x) => x.el.contains(e.target));
    if (!b || b.on) return;
    const p = ((b.from + b.to) / 2 - 1) / Math.max(1, last);
    scrollTo({ top: filmTop - stick + Math.min(1, Math.max(0, p)) * span, behavior: 'instant' });
  });
  // the other theme has its own film: its frames load when the theme changes, the old ones are let go (a phone
  // cannot hold both sets)
  new MutationObserver(() => {
    if (themeNow() === theme) return;
    const old = sets[theme];
    if (old) {
      for (const im of [...old.base, ...old.fine, ...old.sharp.values()])
        if (im && !im.ok && im !== still) { im.onload = im.onerror = null; im.src = ''; }
      for (const im of old.sharp.values()) if (im !== still) im.src = '';
    }
    inflight.clear();
    delete sets[theme];
    theme = themeNow();
    bars();
    showStill(baseSz.dir);
    // what is on screen stays (a copy: the pictures behind it are let go) until the new film has this frame
    if (shownIm && canvas.width) {
      const shot = document.createElement('canvas');
      shot.width = canvas.width; shot.height = canvas.height;
      smoothly(shot.getContext('2d', { alpha: false })).drawImage(canvas, 0, 0);
      swap = { shot, tol: useReel ? 2 : tiers.base.step, t0: performance.now() };
    }
    fade = null;
    shownIm = null;
    // the sharper picture where it rests: the new film's
    resting = false;
    clearTimeout(restTimer);
    restTimer = setTimeout(rest, REST_MS);
    thread();
    pump();
    kick();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ---------------------------------------------------------------- into the configurator
  // The last stretch of the stage builds the PC (assemble.js). The 3D view's own canvas comes into the coda's window
  // (.film-3d: where the 3D view will be, at its size), over the film's last picture, and shows that same picture:
  // the film's bare table (the plate, laid on the 3D floor) and the kit on it in 3D. It fades in over the picture
  // (the two differ only in the light on the pieces), and the scroll builds the PC. Where the stage lets go, the
  // configurator is right under it, its 3D view exactly where the window is: the canvas goes home to it and the steps
  // come in where the last text was. Back up, all of it the other way (once built, over a shorter stretch: see
  // collapse()). A visitor who changed the build, or came with settings in the link, gets the configurator as it is:
  // the film just gives way to it.
  let assembly = null, preparing = false, pinned = false, near3d = false;
  const view = $('#view');
  const box3d = document.createElement('div');
  box3d.className = 'film-3d';
  box3d.setAttribute('aria-hidden', 'true');
  // The bare table is a canvas of its own, its picture drawn into it once with its edges already melted into the
  // studio (the film's frame, its middle two thirds, whole). As a picture with two CSS masks under a 3D transform it
  // was decoded and rastered, masks and all, in the very frame the 3D view faded in (a frame held up to half a
  // second); a canvas is a texture the compositor only moves.
  const plate = document.createElement('canvas');
  plate.className = 'film-plate';
  plate.width = plate.height = 1;
  box3d.append(plate);
  root.querySelector('.film-window')?.after(box3d);
  let plateOk = false, plateSrcNow = '', plateAsk = 0;
  // (a phone, or a small window: the lighter plate; it is a blur of a floor)
  const plateSrc = () => `${BASE}scroll/${themeNow()}/plate${TOUCH || innerWidth * (devicePixelRatio || 1) < 2000 ? '-1600' : ''}.webp`;
  const setPlate = () => {
    const src = plateSrc();
    if (plateSrcNow === src) return;
    plateSrcNow = src;
    const ask = ++plateAsk;
    const im = new Image();
    im.decoding = 'async';
    im.src = src;
    // (decoded off the page's thread, then drawn in a quiet moment: a few ms)
    im.decode().then(() => new Promise((ok) => idle(ok, { timeout: 600 }))).then(() => {
      if (ask !== plateAsk) return;
      const w = im.naturalWidth, h = im.naturalHeight;
      plate.width = w;
      plate.height = h;
      plate.style.width = `${w}px`;
      plate.style.height = `${h}px`;
      const g = plate.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(im, 0, 0);
      // its edges: what the two masks did, once (each fade keeps what is under it, so the corners fade both ways)
      g.globalCompositeOperation = 'destination-in';
      for (const [x1, y1] of [[w, 0], [0, h]]) {
        const fade = g.createLinearGradient(0, 0, x1, y1);
        fade.addColorStop(0.01, 'rgba(0,0,0,0)');
        fade.addColorStop(0.16, '#000');
        fade.addColorStop(0.84, '#000');
        fade.addColorStop(0.99, 'rgba(0,0,0,0)');
        g.fillStyle = fade;
        g.fillRect(0, 0, w, h);
      }
      g.globalCompositeOperation = 'source-over';
      plateOk = true;
      stage3d();
    }).catch(() => {});
  };
  new MutationObserver(() => { if (plateSrcNow) setPlate(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const firstLook = () => !built && !/=/.test(location.hash);
  // another build (the visitor's), or a look of the view's own on: the PC is no longer the film's - it stays as it
  // is, and the film gives way to it without the stretch that built it
  const letGo = () => {
    if (!assembly) return;
    const a = assembly;
    assembly = null;
    a.finish();
    pin(false);
    root.classList.remove('live3d');
    if (built && !root.classList.contains('bare')) queueMicrotask(() => relength(() => root.classList.add('bare')));
  };

  // where the film's last picture lies, seen from where the 3D view is on the stage (CSS px): as paint() lays it, and
  // as the coda moves it
  function pictureRect() {
    const W = canvas.clientWidth, H = canvas.clientHeight, A = plainSz.w && plainSz.h ? plainSz.w / plainSz.h : 16 / 9;
    const pw = Math.max(W, H * A), ph = pw / A, fx = subjectAt(1 + last);
    const x = Math.min(0, Math.max(W - pw, W * (W / H < 4 / 3 ? 0.5 : fx) - pw * fx));
    const s = stage.getBoundingClientRect(), w = root.querySelector('.film-window').getBoundingClientRect();
    const b = box3d.getBoundingClientRect();
    let y = (H - ph) / 2;
    if (stage.classList.contains('stacked')) y += (w.height - H) / 2;   // (stacked, the coda slides it up)
    return { left: x - (b.left - s.left), top: y - (b.top - s.top), width: pw, height: ph };
  }
  const viewBox = () => ({ left: 0, top: 0, width: view.clientWidth, height: view.clientHeight });
  // the page laid out anew (a resized window, a turned phone): the build framed as it now is (after geometry(): this
  // observer comes after the film's own)
  const relayout = new ResizeObserver(() => { if (assembly) { assembly.reframe(pictureRect(), viewBox()); stage3d(); } });
  for (const el of [root, stage, view]) if (el) relayout.observe(el);
  // the engine starts in the film; its first model - the film's build - is laid out on the table the moment it comes,
  // before it is ever drawn
  let assembleMod = null, hooked = false;
  const assembler = () => (assembleMod ??= import('./assemble.js').then((m) => { m.preloadTable(); return m; }));
  // (not LIVE: as for a page with no 3D view - nothing waits on it, nothing holds the scroll for it)
  let failed = !LIVE, earlyOn = false;
  async function early() {
    if (earlyOn) return;
    earlyOn = true;
    fetchFirst();                                           // (the build made ahead comes meanwhile: engine.js)
    if (LIVE) assembler().catch((e) => console.warn(e));
    try { await startViewer(); hook(); } catch (e) { console.warn(e); }
    if (!viewer) { failed = true; waiting(0); prepare(); } // (no 3D view here: the film gives way to the page as it is)
  }
  async function prepare() {
    if (preparing) return;
    preparing = true;
    early();
    try { await startEngine(); } catch (e) { console.warn(e); }
  }
  // the engine once the film's build is on screen: in a quiet moment after (its 11 MB come in a worker)
  let soonT = 0;
  const engineSoon = () => { soonT ||= setTimeout(() => idle(prepare, { timeout: 3000 }), 1500); };
  // In the stretch before the 3D view has the build (a slow phone, a slow network): the film's last picture holds, a
  // quiet line says the 3D is on its way, and the build takes over there the moment it comes.
  // ...and the page holds there: scrolled on, it would go through the build over a still picture, and the 3D would
  // come in further on, the PC already built (or not at all, the configurator reached first). Only for a visitor
  // scrolling in from above (not a key or a link that jumps there), and for a while at most (a 3D view slower than
  // that: on as before). A touch screen's own glide is stopped there (.held), a moment.
  const HOLD_MS = 8000;
  const holdY = () => filmTop - stick + span + close + 2;   // (just into the build's stretch: the quiet line shows)
  let heldAt = 0, unheld = false, heldT = 0;
  function held(prev) {
    const h = holdY();
    if (unheld || passing || assembly || failed || merged || !firstLook() || CALM.matches) return false;
    if (lastY <= h + 1) { if (lastY < h - innerHeight) heldAt = 0; return false; }
    if (!heldAt) {
      if (prev > h + 1 || lastY - prev > innerHeight) return false;
      heldAt = performance.now();
      early();
    }
    if (performance.now() - heldAt > HOLD_MS) { unheld = true; return false; }
    block(true);
    if (TOUCH) {
      document.documentElement.classList.add('held');
      clearTimeout(heldT);
      heldT = setTimeout(() => document.documentElement.classList.remove('held'), 160);
    }
    return true;
  }
  // While it holds, the wheel and a finger do not take the page on down at all: moved and put back, the page would
  // never be at rest, and the 3D view's heavy steps wait for a rest (state.js) - the hold would keep it from coming.
  // (Listened to only then: a listener that can stop them costs every scroll a wait on the page.)
  let blocking = false, fingerY = null;
  const holds = () => {
    if (unheld || passing || assembly || failed || merged || !heldAt || scrollY < holdY() - 2) return false;
    if (performance.now() - heldAt > HOLD_MS) { unheld = true; return false; }
    return true;
  };
  const onWheel = (e) => { if (!holds()) block(false); else if (e.deltaY > 0) e.preventDefault(); };
  const onTouch = (e) => {
    const y = e.touches[0]?.clientY;
    if (e.type === 'touchstart' || y == null) { fingerY = y ?? null; return; }
    if (!holds()) { block(false); return; }
    // (a finger going up: the page would go down; a scroll already under way cannot be stopped here - held() puts it back)
    if (fingerY != null && y < fingerY && e.cancelable) e.preventDefault();
    fingerY = y;
  };
  function block(on) {
    if (on === blocking) return;
    blocking = on;
    stillInput(on);
    fingerY = null;
    const f = on ? addEventListener : removeEventListener;
    f('wheel', onWheel, { passive: false });
    f('touchstart', onTouch, { passive: true });
    f('touchmove', onTouch, { passive: false });
  }
  // The arrival. The scroll that brought the visitor down through the build ends at the configurator; what is left of
  // it - a finger's fling, a trackpad's glide - would carry the page on past it (a phone: a screen further, down to
  // the builds under it) or, the pointer over the 3D view, zoom the PC away. So for a moment after arriving the page
  // stays where the stage lets go: put back there, the wheel going on down not listened to (nor passed to the view),
  // until that scroll is over - a pause in it, the finger lifted - and never for long. A scroll back up, a key, or a
  // link that takes the page elsewhere (passing) are not held.
  const CATCH_MS = 3000, CATCH_QUIET = 320;
  let catchEnd = 0, catchT = 0, catchY = null;
  const catchQuiet = () => {
    clearTimeout(catchT);
    catchT = setTimeout(() => (touching && performance.now() < catchEnd ? catchQuiet() : uncatch()), CATCH_QUIET);
  };
  const onCatchWheel = (e) => {
    if (e.ctrlKey) return;                                  // (a pinch: the browser's zoom)
    if (e.deltaY <= 0) { uncatch(); return; }
    // (never for long: a wheel that never pauses - a trackpad's glide, a wheel spun on - is let go after CATCH_MS too;
    // arrive() only checks it on a scroll, and the wheel held here makes none)
    if (performance.now() > catchEnd) { uncatch(); return; }
    e.preventDefault();
    e.stopPropagation();                                    // (not the 3D view's zoom either)
    catchQuiet();
  };
  const onCatchTouch = (e) => {
    const y = e.touches[0]?.clientY;
    // (a new touch is the visitor's own: the steps scroll at once)
    if (e.type === 'touchstart') { uncatch(); return; }
    if (y == null) { catchY = null; return; }
    if (catchY != null && y < catchY && e.cancelable) e.preventDefault();
    catchY = y;
  };
  function uncatch() {
    if (!catchEnd) return;
    catchEnd = 0;
    catchY = null;
    clearTimeout(catchT);
    removeEventListener('wheel', onCatchWheel, { capture: true });
    removeEventListener('touchstart', onCatchTouch, { capture: true });
    removeEventListener('touchmove', onCatchTouch, { capture: true });
    removeEventListener('keydown', uncatch, { capture: true });
  }
  // the finger's last scroll, begun above the configurator (its glide lasts a few seconds at most)
  let flungAt = 0;
  const flung = () => flungAt > 0 && performance.now() - flungAt < 5000;
  const snap = (on) => { document.documentElement.classList.toggle('snap-end', on); if (!on) flungAt = 0; };
  function arrive(prev) {
    const e = endY();
    if (!catchEnd) {
      // (come down into it by a scroll: not a jump, not from under it)
      // (a finger's fling from above, however far it went before the page could answer)
      if (merged || passing || prev >= e - 1 || lastY < e - 1 || (lastY - prev > innerHeight && !flung())) return;
      catchEnd = performance.now() + CATCH_MS;
      addEventListener('wheel', onCatchWheel, { passive: false, capture: true });
      addEventListener('touchstart', onCatchTouch, { passive: true, capture: true });
      addEventListener('touchmove', onCatchTouch, { passive: false, capture: true });
      addEventListener('keydown', uncatch, { capture: true });
      catchQuiet();
    } else if (performance.now() > catchEnd || lastY < e - 2) { uncatch(); return; }
    if (lastY <= e) return;
    dispatchEvent(new Event('b2r:jump'));                  // (put back, not scrolled up: the header stays away - main.js)
    scrollTo({ top: e, behavior: 'instant' });
    lastY = sy = scrollY;
    if (TOUCH) {                                            // (the browser's own glide stops there)
      document.documentElement.classList.add('held');
      clearTimeout(heldT);
      heldT = setTimeout(() => document.documentElement.classList.remove('held'), 160);
    }
    catchQuiet();
  }
  // A link of the page that takes it elsewhere (main.js: the builds under the configurator, the top): its scroll goes
  // through the film as through any page - not held at the table, not driven into the configurator - until it ends.
  let passing = false, passT = 0;
  const passed = (ms) => { clearTimeout(passT); passT = setTimeout(() => { passing = false; }, ms); };
  addEventListener('b2r:goto', () => { passing = true; snap(false); stopAuto(); release(); uncatch(); block(false); passed(500); });
  addEventListener('scroll', () => { if (passing) passed(300); }, { passive: true, capture: true });
  // The quiet line is up for a while at most: a 3D view that has not the build by then (a slow GPU, a build that did
  // not come) is not waited for any more - the film gives way to the page as it is, the engine renders the PC there.
  const LATE_MS = HOLD_MS;
  let lateT = 0;
  function waiting(a) {
    const on = a > 0 && !merged && !passing && !assembly && !failed && !waited && firstLook();
    if (on !== root.classList.contains('waiting')) root.classList.toggle('waiting', on);
    if (on && !lateT) lateT = setTimeout(late, LATE_MS);
  }
  // (The build is not given up for that: if it comes while the visitor is still above the configurator - it was a
  // moment away, often - it takes over there as it would have. Only the wait is over.)
  let waited = false;
  function late() {
    lateT = 0;
    if (assembly || failed || !firstLook()) return;
    if (!root.classList.contains('waiting')) return;        // (gone back up meanwhile: the wait starts anew there)
    waited = true;
    unheld = true;
    block(false);
    waiting(0);
    prepare();
    measure();
  }
  function ready3d() {
    measure();
    if (!merged && !touching && asmT > 0 && went >= 0) take(0);
  }
  // The 3D view's first model is the film's build: it is laid on the table the moment it comes, before it is ever
  // drawn. The view is hooked as soon as it exists, whoever started it (engine.js tells), before any model can come.
  addEventListener('b2r:viewer', () => hook());
  function hook() {
    const v = viewer;
    if (hooked || !v || !LIVE) return;
    hooked = true;
    if (v.model || !firstLook()) return;                    // (a model on screen already: it stays as it is)
    setPlate();
    assembler().catch(() => {});
    const load = v.load;
    let first = true;
    v.load = function (buf, ext, opts = {}) {
      const film = first && firstLook();
      first = false;
      load.call(this, buf, ext, film ? { ...opts, still: true } : opts);
      if (assembly && v.model !== assembly.model) letGo();
      if (!film) return;
      const model = v.model;
      // (each heavy step in a pause of the scroll: the build taken apart onto the table, then its first draw)
      // (each step a few ms at a time, after a frame: the film's scroll goes on as smooth meanwhile)
      // (the visitor in the configurator already - the wait given up, a link: the build stays as it is there, never
      // taken apart under their eyes)
      const gone = () => failed || merged || !firstLook() || v.model !== model;
      assembler().then(async (mod) => { await afterFrame(); return gone() ? null : mod.fromTable(v, pictureRect(), viewBox()); }).then(async (a) => {
        if (!a || gone() || v.model !== a.model) { a?.finish(); return; }
        await afterFrame();
        await v.warm();
        if (gone()) { a.finish(); return; }
        assembly = a;
        // (come in the middle of its stretch - a reload there, a wait given up: it fades in over the film's picture,
        // not cut to)
        if (asmT > a.fade) {
          box3d.classList.add('late');
          setTimeout(() => box3d.classList.remove('late'), 700);
        }
        root.classList.add('live3d');
        stage3d();
        ready3d();
        if (asmT > 0) engineSoon();                         // (only once the build's stretch is on screen: measure())
      }, (e) => console.warn(e));
    };
  }

  // the canvas on the stage (while the PC is built) or home in the configurator
  function pin(on) {
    const v = viewer;
    if (on === pinned || !v) return;
    pinned = on;
    const c = v.renderer.domElement;
    (on ? box3d : view).append(c);
    c.tabIndex = on ? -1 : 0;
    v.pinned = on;
    v.controls.enabled = !on;
    box3d.classList.toggle('on', on);
    v.dirty = true;
  }
  const smooth = (x) => x * x * (3 - 2 * x);
  const seg = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  // the build at the scroll's place: the pieces, the camera, the table under them, the window over the picture
  function stage3d() {
    const v = viewer;
    if (assembly && v?.model !== assembly.model) letGo();  // (another build came: it is the visitor's)
    const home = merged && ka >= 1;
    // (back into the stretch from the configurator: it comes apart from where the visitor left it, if it can)
    if (assembly?.parked && !home && !assembly.resume(pictureRect(), viewBox())) letGo();
    if (!assembly) { pin(false); box3d.style.opacity = 0; return; }
    if (home) { assembly.park(); pin(false); return; }    // (the configurator's: the view is the visitor's)
    assembly.at(ka);
    // (from a little before the build's stretch - near3d - the canvas is on the stage already, the table laid, both
    // drawn at a thousandth of opacity: moved and rastered then, the frame the 3D view fades in at only changes an
    // opacity)
    const on = !merged && (ka > 0 || near3d);
    pin(on);
    box3d.style.opacity = Math.max(on ? 0.001 : 0, smooth(seg(ka, 0, assembly.fade * 0.9))).toFixed(4);
    // the bare table: on the 3D floor, under the camera as it rises; it gives way to the studio as the camera leaves it
    const m = plateOk ? assembly.plateMatrix(plate.width, plate.height) : null;
    plate.style.opacity = m ? (1 - smooth(seg(ka, 0.26, 0.58))).toFixed(4) : 0;
    if (m) plate.style.transform = m;
  }
  let settled = 0, arrived = 0;
  function setMerged(m) {
    if (m === merged) return;
    merged = m;
    if (m) arrived = performance.now();
    root.classList.toggle('merged', m);
    bars();
    // (the engine, if it has not started yet: in a quiet moment after the configurator has come in - its start, its
    // status line and its 11 MB, in the frame it hands over at, held it up)
    if (m) setTimeout(() => idle(() => { if (merged) prepare(); }, { timeout: 1500 }), 500);
    // (scrolled into the editor: it is yours - a soft settle, now and then)
    if (m && engaged && performance.now() - settled > 4000) { settled = performance.now(); softly(0.6, () => sfx.settle()); }
    stage3d();
    atRest();
  }
  // Only the first time do the pieces come from the table. Once the visitor is in the configurator and the page is
  // at rest (no finger on it: a phone's glide is over), the stretch that built the PC goes: all of it is above, so the
  // page's place is moved up by as much and nothing on screen moves. Back up from the configurator, the film is right
  // there - not a long way back through the build.
  // (the fingers counted by the browser: one lifted off something that has just gone from the page is not heard here)
  addEventListener('touchstart', (e) => {
    touching = e.touches.length;
    // (begun above the configurator, on a screen where it is one screen: this scroll ends there at the furthest)
    const above = !merged && !passing && stacked.matches && scrollY < endY() - 2;
    // (the browser's stop put on well above it only: Safari goes to a stop nearby the moment there is one, a jump under
    // the finger; on already, it stays on)
    const html = document.documentElement.classList;
    if (!above) snap(false);
    else if (!html.contains('snap-end') && endY() - scrollY > innerHeight * 0.6) snap(true);
    flungAt = above ? performance.now() : 0;
  }, { passive: true });
  for (const ev of ['touchend', 'touchcancel']) addEventListener(ev, (e) => { touching = e.touches.length; if (flungAt) flungAt = performance.now(); atRest(); aim(); steer(true); }, { passive: true });
  addEventListener('scroll', () => {
    const y = sy;                                           // (read before the film wrote its styles: track)
    if (y !== wentY) { went = Math.sign(y - wentY); wentY = y; }
    atRest();
    aim();
  }, { passive: true });
  // A phone's configurator is one screen. Come down into it by a swipe, the glide may carry the page past it - a
  // thumb's fling, most of a screen: once at rest, just after arriving, it is put square on the screen (and held
  // there: main.js). (Only then - going on down further, or back up, the page stays where the visitor leaves it.)
  const stacked = matchMedia(NARROW);
  let went = 0, wentY = scrollY, aimT = 0;
  function aim() {
    clearTimeout(aimT);
    aimT = setTimeout(() => {
      // (at rest a hair short of it - a rounding, the browser's own stop: the film's last text would stay over it)
      const short = endY() - scrollY;
      if (!merged && short > 0 && short <= 12 && !touching && !passing && stacked.matches) { scrollTo({ top: endY(), behavior: 'instant' }); return; }
      if (!merged || went <= 0 || touching || !stacked.matches || performance.now() - arrived > 4000) return;
      const t = $('.workbench')?.getBoundingClientRect().top ?? 0;
      if (!(t < 0 ? -t < innerHeight * 0.8 || flung() : t < innerHeight * 0.25)) return;
      // (never short of where the stage lets go - the film would come back over it: a few px may lie between)
      const to = Math.max(scrollY + t, filmTop - stick + span + coda + 1);
      if (Math.abs(to - scrollY) > 1) scrollTo({ top: to, behavior: CALM.matches ? 'instant' : 'smooth' });
    }, 160);
  }
  function atRest() {
    clearTimeout(rested);
    // (a second at rest: the configurator's keys have faded in by then - the page painted anew where it moves, a
    // frame later than the others, is then a frame where nothing moves)
    if (!built && merged) rested = setTimeout(collapse, 1000);
  }
  function collapse() {
    if (built || !merged) return;
    if (touching) { atRest(); return; }
    built = true;
    // (the PC of the film: a short stretch, where it comes apart and back again; else none)
    relength(() => { root.classList.add('built'); root.classList.toggle('bare', !assembly); });
  }
  // The stretch above the configurator changes its length: where the 3D view is on screen, before and after - whatever
  // the browser's own scroll anchoring did meanwhile - the page is put back so that it has not moved.
  function relength(change) {
    const was = view.getBoundingClientRect().top;
    change();
    const moved = view.getBoundingClientRect().top - was;
    if (Math.abs(moved) > 0.5) {
      dispatchEvent(new Event('b2r:jump'));                  // (the page's place moves, not the visitor: the header stays - main.js)
      scrollBy({ top: moved, behavior: 'instant' });
    }
    geometry();
    measure();
  }
  // the keyboard in the configurator while the film still covers it (a Tab from the last text): the page goes on to it
  $('#build')?.addEventListener('focusin', () => { if (!merged) toConfigurator(); });
  function toConfigurator() {
    unheld = true;                                          // (the film skipped: nothing holds it back)
    snap(false);
    scrollTo({ top: filmTop - stick + span + coda + 1, behavior: 'instant' });
    measure();
    collapse();
  }
  // ...and it stays there: a glide of the page still on its way, or sizes that change as the build comes in, could leave it
  // short of the configurator, the film's last text over it. Looked at again a few times, unless the visitor has the page.
  let homeT = [];
  const leave = () => { for (const t of homeT) clearTimeout(t); homeT = []; };
  for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'b2r:goto', 'b2r:up']) addEventListener(ev, leave, { passive: true, capture: true });
  function home() {
    leave();
    toConfigurator();
    homeT = [250, 800, 1600, 3000].map((ms) => setTimeout(() => {
      if (merged && Math.abs(scrollY - endY()) <= 8) return;
      geometry();
      toConfigurator();
    }, ms));
  }
  // The build drives itself on. In its stretch - from the moment the film's picture has become the 3D view to the
  // configurator - the page never stops halfway: a scroll let go there glides on, losing its speed down to a steady
  // cruise that always gets there, and a finger or the wheel gives it speed again. A fling too fast for it (the build
  // would only flash by, a frame here and there) is taken over from a little before, and brought down well before
  // the end: the build is always seen whole, and it arrives softly. (Back up - a finger, the wheel or a key upwards -
  // it lets go at once.)
  const endY = () => filmTop - stick + span + coda + 1;
  const buildY = () => filmTop - stick + span + close + (assembly?.fade ?? 0) * asm;
  const cruise = () => innerHeight / 2400;                  // px per ms: a screen in 2.4 s
  const fastest = () => innerHeight / 650;                  // a screen in 0.65 s
  const brake = () => fastest() ** 2 / (2 * innerHeight * 0.55);   // from the fastest to a stop in half a screen
  let drive = null, vel = 0, steerT = 0;
  // the page's own speed (px per ms): over its last tenth of a second of scroll events (a fling's own speed as it is let
  // go - an average over longer would lag behind it)
  // (and the page's place, read here - first of all, before anything is written - by whatever runs after it: in the
  // scroll's own listeners and in the next frame, a read of scrollY after the film has written its styles lays the
  // page out there and then, some 10 ms each)
  const trail = [];
  let sy = scrollY;
  function track() {
    const now = performance.now(), y = sy = scrollY;
    if (trail.length && now - trail[trail.length - 1][0] > 200) trail.length = 0;
    trail.push([now, y]);
    while (trail.length > 2 && now - trail[1][0] >= 100) trail.shift();
    const [t0, y0] = trail[0];
    vel = now - t0 >= 8 ? (y - y0) / (now - t0) : 0;
  }
  addEventListener('scroll', track, { passive: true, capture: true });     // (before measure reads it)
  const drivable = () => !!assembly && !assembly.parked && !merged && !passing && !failed && !CALM.matches;
  // the page's speed now: none if it has not moved for a moment
  const moving = () => (trail.length && performance.now() - trail[trail.length - 1][0] < 120 ? Math.max(0, vel) : 0);
  function steer(letGo = false) {
    if (drive || touching || !drivable() || went < 0) return;
    const y = sy;
    if (y >= endY() - 1) return;
    // (a fling: taken over from half a screen before the build)
    if (vel > fastest() * 1.1 && y >= buildY() - innerHeight * 0.5) { take(vel); return; }
    if (y < buildY() - 1) return;
    // a finger let go in the build: on at its speed (the browser's own glide would leave the build half done)
    if (letGo) { take(moving()); return; }
    // let go in the build: once the page's own glide is down to the cruise (or has stopped), on from there
    if (vel > 0 && vel <= cruise()) { take(vel); return; }
    clearTimeout(steerT);
    steerT = setTimeout(() => { if (!drive && !touching && went >= 0 && drivable() && scrollY >= buildY() - 1) take(0); }, 140);
  }
  function take(v0, boost = 1, done = null) {
    if (drive || touching || !drivable() || sy >= endY() - 1) return false;
    clearTimeout(steerT);
    auto = null;
    // its braking: enough to stop by the end from the speed it is taken at (a fling late in the build brakes harder,
    // but from its own speed - never a jump down)
    // (from the page's own speed at least: whatever takes it - a stop, the 3D view ready mid-glide - it goes on from it)
    const v = Math.min(Math.max(0, v0, moving()), innerHeight / 80), left = endY() - scrollY;
    drive = { v, a: Math.max(brake(), (v * v) / (2 * left)), t: performance.now() - 1000 / 60, y: scrollY, boost, done };
    // (on a touch screen the browser's own glide stops here: this one goes on from its speed)
    if (TOUCH) document.documentElement.classList.add('driven');
    addEventListener('wheel', wheelOn, { passive: false });
    requestAnimationFrame(driveOn);
    return true;
  }
  function release() {
    if (!drive) return;
    drive = null;
    document.documentElement.classList.remove('driven');
    removeEventListener('wheel', wheelOn, { passive: false });
  }
  function driveOn(now) {
    const d = drive;
    if (!d) return;
    const dt = Math.min(50, Math.max(1, now - d.t));
    d.t = now;
    // (moved under it - a link, a key, the browser - or the build gone: the page is the visitor's again)
    if (Math.abs(sy - d.y) > 2) { release(); return; }
    if (!drivable()) { const done = merged ? d.done : null; release(); done?.(); return; }   // (merged: arrived)
    const end = endY(), left = end - d.y;
    if (left <= 0.5) { scrollTo({ top: end, behavior: 'instant' }); const done = d.done; release(); done?.(); return; }
    // down to the cruise (a fling: slowly; up from a stop: a little quicker), never faster than the build can be
    // seen, and braking towards the end
    const c = cruise() * d.boost;
    const k = 1 - Math.exp(-dt / (d.v > c ? 420 : 240));
    let v = d.v + (c - d.v) * k;
    if (v > fastest()) v = Math.max(fastest(), d.v - fastest() * dt / 260);   // (a fling: down to the fastest in a breath)
    v = Math.min(v, Math.sqrt(2 * d.a * left));
    v = Math.max(v, Math.min(left / dt, 0.02));
    d.v = v;
    d.y = Math.min(end, d.y + v * dt);
    scrollTo({ top: d.y, behavior: 'instant' });
    requestAnimationFrame(driveOn);
  }
  // the wheel while it drives: down adds speed, up lets go (only listened to - not passively - while it drives)
  function wheelOn(e) {
    if (!drive) return;
    if (e.deltaY > 0) { e.preventDefault(); drive.v = Math.min(fastest(), drive.v + e.deltaY * (e.deltaMode ? 0.04 : 0.002)); } else release();
  }
  // the page taken to `to` over `ms`, a frame at a time (the film follows it as it follows any scroll)
  function glide(to, ms) {
    auto = { from: scrollY, to, t0: performance.now(), ms, set: scrollY, dir: Math.sign(to - scrollY) || 1 };
    requestAnimationFrame(play);
  }
  function play(now) {
    if (!auto) return;
    const y = sy, d = auto.dir;
    // (taken back the other way, or - on the way down - the build is the visitor's now)
    if ((y - auto.set) * d < -2 || (d > 0 && !assembly && !auto.free)) { auto = null; return; }
    const k = Math.min(1, (now - auto.t0) / auto.ms);
    const want = auto.from + (auto.to - auto.from) * (1 - Math.cos(Math.PI * k)) / 2;
    // (a scroll of the visitor's ahead of it leads: it goes on from there)
    if ((want - y) * d > 0.5) { auto.set = want; scrollTo({ top: want, behavior: 'instant' }); } else auto.set = y;
    if (k < 1 && (auto.to - y) * d > 0) requestAnimationFrame(play);
    else { const done = auto.done; auto = null; done?.(); }
  }
  // a phone's configurator holds the screen: its key takes the page back up into the film (main.js) - the PC comes
  // apart on the way, as it does for a scroll up - to where the film's last frames are
  // (a build picked under it, or its list: straight to the configurator, where the film has given way - steps.js)
  addEventListener('b2r:build', (e) => { e.preventDefault(); home(); });
  addEventListener('b2r:up', (e) => {
    snap(false);
    e.preventDefault();
    glide(filmTop - stick + span, built && !root.classList.contains('bare') ? 2600 : 1600);
  });
  const stopAuto = () => { auto = null; };
  // (a finger takes it: the page is its own again, a lift of it may hand it back - steer)
  addEventListener('touchstart', () => { stopAuto(); release(); }, { passive: true });
  addEventListener('wheel', (e) => { if (e.deltaY < 0) stopAuto(); }, { passive: true });
  addEventListener('keydown', (e) => {
    if (/^(ArrowUp|PageUp|Home)$/.test(e.key) || (e.key === ' ' && e.shiftKey)) stopAuto();
    release();
  });

  // The sounds of the build: a browser lets a page make them only after a click or a key on it, never for a scroll.
  // The header has a key for them: a speaker that says whether they can be heard now (crossed out until the page may
  // make them, or while they are off), and turns them on or off.
  const key = document.querySelector('.top-sound');
  const hush = () => {
    const on = audible();
    root.classList.toggle('hush', soundOn() && !on);
    if (!key) return;
    const k = on ? 'sound_mute' : 'sound_unmute';
    key.classList.toggle('muted', !on);
    key.dataset.i18nTip = key.dataset.i18nAria = k;
    key.dataset.tip = t(k);
    key.setAttribute('aria-label', t(k));
  };
  addEventListener('b2r:sound', hush);
  hush();
  key?.addEventListener('click', () => {
    // (what the key showed, not the sound now: the same click has just let the page make sounds)
    if (!key.classList.contains('muted')) { setSound(false); return; }
    setSound(true);
    setTimeout(() => softly(0.6, () => sfx.snap(0, 1)), 80);
  });
  // "Open the configurator", the keys that skip the film (the header's too, the link that skips to the configurator, from
  // above it): the page goes on to where the film has given way
  for (const a of document.querySelectorAll('a[href="#configurator"]')) a.addEventListener('click', (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!root.contains(a) && scrollY >= endY() - 1) return;   // (from under it: the page's own way up - main.js)
    e.preventDefault();
    e.stopPropagation();
    const wb = $('#configurator');
    const focus = () => {
      if (!wb.matches('[tabindex]')) wb.setAttribute('tabindex', '-1');
      wb.focus({ preventScroll: true });
    };
    // (straight there, both: a visitor who asks for the configurator has it at once, not after the rest of the film)
    home();
    focus();
  });

  // (all of the film set up: it starts - a page opened further down starts the engine at once, see measure())
  geometry();
  fit();
  measure();
  booted = true;
  // the 3D view and the build made ahead start once the page has come and the first pictures are on screen - most
  // visitors look at the first one a moment, and its heavy steps are done by the time the film is played
  // The configurator painted once at the start, unseen (a thousandth of opacity, for three frames, on the screen): the
  // first paint of its text and of its frosted keys is slow (the browser's glyphs and blur, made once for the page),
  // and done here - in a pause of the scroll near the start - it no longer holds up the frame it fades in at.
  function warmPaint() {
    const w = $('.build .workbench');
    if (!w || merged || built) return;
    const r = w.getBoundingClientRect();
    const was = w.getAttribute('style');
    w.style.cssText += `;transform:translateY(${-r.top}px);opacity:.001;pointer-events:none;transition:none;position:relative;z-index:1`;
    w.inert = true;
    // (put back, the film measures it again: lifted out of the page meanwhile, it may have been measured there - its
    // observer sees its size, which comes back the same, not its place - and the configurator would come up under the
    // stage thousands of px off, the film giving way to nothing)
    const back = () => {
      if (was == null) w.removeAttribute('style'); else w.setAttribute('style', was);
      w.inert = false;
      geometry();
      measure();
    };
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(back)));
  }
  // (and the 3D view's WebGL context, made ahead too: gl-ahead.js). Each is a wait on the GPU (a tenth of a second):
  // each in a pause of the scroll of its own
  const atLoad = async () => {
    await quiet(250, 6000);
    warmPaint();
    await afterFrame();
    await quiet(250, 6000);
    if (!root.classList.contains('plain')) glAhead();
  };
  if (document.readyState === 'complete') atLoad(); else addEventListener('load', atLoad, { once: true });
  // (once the film's pictures are all in - or, on a very slow network, after a while anyway)
  // (a touch screen - a phone, on its data most likely - only once the film is played: the 3D view and its build are
  // more than a MB a visitor who only reads the first text never sees; it comes long before the build's stretch)
  // (a wide screen: as soon as the film is played, too, its pictures in or not - a reader who scrolls on steadily
  // never pauses, and the 3D view's steps, each in a quiet moment, need the whole film to be ready at its end)
  const soon = () => Promise.race([loaded, new Promise((ok) => setTimeout(ok, 12000)), ...(TOUCH ? [] : [played])])
    .then(() => (TOUCH ? played : null))
    .then(() => idle(() => { if (!root.classList.contains('plain')) early(); }, { timeout: 2000 }));
  if (document.readyState === 'complete') soon(); else addEventListener('load', soon, { once: true });

  // The phone's own bars take the colour of the picture's top edge while it is up there (bars.js): each picture's,
  // read ahead (scripts/blender/scroll_edges.py, some 4 kB) - an upright screen sees the middle of the upright set.
  let edges = null;
  fetch(`${BASE}scroll/edges.json${ver}`, { priority: 'low' }).then((r) => (r.ok ? r.json() : null))
    .then((j) => { edges = j; bars(); }).catch(() => {});
  // (the 3D view in its window, mostly in, up at the top edge: its studio - film-3d takes no pointer, so bars.js
  // cannot find it there)
  let boxUp = false;
  barsFilm((fresh) => {
    if (fresh) {
      boxUp = false;
      if (box3d.classList.contains('on') && +(box3d.style.opacity || 0) >= 0.5) { const r = box3d.getBoundingClientRect(); boxUp = r.top <= 1 && r.bottom > 1; }
    }
    if (boxUp) return studio();
    const set = edges?.[theme];
    if (!set || root.classList.contains('plain')) return null;
    const tall = canvas.width / canvas.height < 4 / 3 && tallSz;
    const s = tall ? set.tall : set.wide, step = tall ? tallSz.step : plainSz.step;
    const i = Math.min(s.length / 6 - 1, Math.max(0, Math.round(Math.max(0, shownFrame) / step)));
    return '#' + s.slice(i * 6, i * 6 + 6);
  });

  // ---------------------------------------------------------------- a reload, or back to this page
  // The browser would put the page back where it was before the film has its length (this script lays it out, once
  // the list of frames has come), and with the stretch the build took away back in: somewhere in the film, not in the
  // configurator. So the film keeps the page's place in its history entry and puts it back itself, laid out as it was.
  // (laid out once the page is all there: the configurator and the builds under the film give it its length)
  if (back) await pageReady;
  let settling = false;
  if (back) {
    // (a PC built before this load, the page back at the configurator or under it: the configurator as it is - the PC
    // is not the film's one any more. Back in the film above it - a reload at the top - the film is as on a first
    // visit: its build comes again. Above the build's stretch, the page is as long either way.)
    let y = back.y;
    geometry();
    const from = filmTop - stick + span + close;
    if (back.built && y >= from) {
      built = true;
      root.classList.add('built', 'bare');
      geometry();
      // (the short stretch it had then, under the configurator's place: gone)
      if (back.cut > 0 && y > from) y = Math.max(from, y - back.cut);
    }
    const put = () => { scrollTo({ top: y, behavior: 'instant' }); measure(); };
    put();
    // (a place under the configurator, the page there not all in yet - its steps, its builds come with the model's
    // files: put back again as it grows, until it reaches; never against the visitor's own scroll)
    if (Math.abs(scrollY - y) > 2) {
      settling = true;
      const grow = new ResizeObserver(() => { put(); if (Math.abs(scrollY - y) <= 2) stop(); });
      const evs = ['wheel', 'touchstart', 'keydown'];
      const stop = () => { settling = false; grow.disconnect(); for (const ev of evs) removeEventListener(ev, stop); };
      grow.observe(document.body);
      for (const ev of evs) addEventListener(ev, stop, { passive: true });
      setTimeout(stop, 4000);
    }
  } else if (/=/.test(location.hash)) {
    // a link with a build in it (shared, or a build's own page): the page opens at the configurator with it, the film
    // above it skipped - laid out first, the configurator and the builds under the film give the page its length
    await pageReady;
    geometry();
    toConfigurator();
  }
  let placeT = 0;
  const keepPlace = () => {
    clearTimeout(placeT);
    if (settling) return;                                   // (not back where it was yet: that place is kept)
    try {
      const cut = built && !root.classList.contains('bare') ? asm : 0;
      history.replaceState({ ...(history.state ?? {}), film: { y: Math.round(scrollY), built, cut } }, '');
      history.scrollRestoration = 'manual';
    } catch { /* (too many in a row: the next one) */ }
  };
  addEventListener('scroll', () => { clearTimeout(placeT); placeT = setTimeout(keepPlace, 300); }, { passive: true });
  addEventListener('pagehide', keepPlace);
}
