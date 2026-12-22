// The film: a picture sequence rendered in Blender (scripts/blender/scroll.py), drawn on a canvas as the page scrolls.
// Which pictures there are, and which text goes with which, is in docs/scroll/film.json, written into the page.
//
// Three sets of the same pictures: a small one with few of them ("base", or "tall" - upright - on a phone) that comes
// first and covers the whole film; the full one ("fine"), asked for around the place the visitor is at; and a large one
// ("sharp") for the picture the scroll rests on. What is on screen is always the best one already here for that place.
import { BASE, CALM } from '../core/dom.js';

const meta = JSON.parse(document.getElementById('filmMeta')?.textContent.trim() || 'null');
const FIRST = 8;                    // the first pass over the base set takes one picture in eight, then the rest
const LOADS = 8;                    // downloads at once
const LEAD = 130;                   // pictures of the full set asked for ahead while it plays by itself
const NEAR = 14, KEEP = 40;         // pictures decoded ahead of the place, and kept
const SETTLE = 90;                  // ms the picture takes to catch up with a scroll

// Where a 16:9 picture goes on a w x h stage: it covers it, with its subject (63 % across it) at 63 % of a wide stage -
// the text has the left - and in the middle of an upright one. (The same place for the first picture: page.css.)
const SUBJECT = 0.63;
export const upright = (w, h) => w / h < 0.9;
export function pictureRect(w, h) {
  const s = Math.max(w / 16, h / 9), pw = 16 * s, ph = 9 * s;
  const x = upright(w, h) ? Math.min(0, Math.max(w - pw, w / 2 - pw * SUBJECT)) : (w - pw) * SUBJECT;
  return { x, y: (h - ph) / 2, w: pw, h: ph };
}

export class Film {
  constructor(canvas, onPicture) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: false });
    this.onPicture = onPicture;
    this.last = (meta?.frames ?? 1) - 1;                  // places: 0..last, one a picture of the full set
    this.beats = (meta?.beats ?? []).map((b) => b.from - 1);
    this.at = this.want = 0;
    this.shown = null;
    this.blobs = new Map();                               // picture address -> its bytes (or the request for them)
    this.bitmaps = new Map();                             // ... -> decoded, the last used at the end
    this.queue = [];
    this.loading = 0;
    this.resize();
  }

  get ready() { return !!meta && !CALM.matches; }
  // on the last picture, and it is there
  get ended() { return this.want >= this.last && this.at > this.last - 0.5; }

  set(role) { return meta.sizes.find((s) => s.role === role); }
  url(set, place) {
    const n = Math.round(place / set.step) + 1;
    return `${BASE}scroll/${document.documentElement.dataset.theme}/${set.dir}/${String(n).padStart(4, '0')}.webp?v=${meta.v}`;
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, dpr = Math.min(devicePixelRatio, 2);
    if (!w || !h || (this.w === w && this.h === h)) return;
    Object.assign(this, { w, h, dpr });
    // (no more pixels than the largest picture has)
    const k = Math.min(dpr, 2560 / pictureRect(w, h).w);
    this.canvas.width = Math.round(w * k);
    this.canvas.height = Math.round(h * k);
    this.shown = null;
    if (!this.ready) return;
    this.base = upright(w, h) && w < 700 ? this.set('tall') : this.set('base');
    this.fine = this.base.role === 'tall' ? this.base : this.set('fine');
    this.sharp = this.base.role !== 'tall' && w * dpr > 1700 ? this.set('sharp') : null;
    this.kick();
  }

  // the other theme's pictures (a promise: the first of them is on screen, or a moment has passed)
  theme() {
    if (!this.ready || !this.at) return Promise.resolve();
    this.blobs.clear();
    this.queue = [];
    this.shown = null;
    this.wake(true);
    this.kick();
    return new Promise((ok) => { this.drawn = ok; setTimeout(ok, 500); });
  }

  // ---------------------------------------------------------------- the pictures
  // the base set: a coarse pass (once the page is loaded), then the rest of it (once it scrolls)
  wake(all = false) {
    if (!this.ready) return;
    this.woken ||= all;
    const { step } = this.base;
    for (let p = 0; p <= this.last; p += step * FIRST) this.ask(this.url(this.base, p));
    if (all && !(this.base === this.fine)) for (let p = 0; p <= this.last; p += step) this.ask(this.url(this.base, p));
    if (all) this.ask(this.url(this.fine, this.last), true);
    this.pump();
  }
  ask(url, first = false) {
    if (this.blobs.has(url) || this.queue.includes(url)) return;
    if (first) this.queue.unshift(url); else this.queue.push(url);
  }
  pump() {
    while (this.loading < LOADS && this.queue.length) {
      const url = this.queue.shift();
      this.loading++;
      this.blobs.set(url, null);
      fetch(url, { priority: 'low' }).then((r) => (r.ok ? r.blob() : null)).catch(() => null).then((b) => {
        this.loading--;
        if (b) this.blobs.set(url, b); else this.blobs.delete(url);
        if (b && this.nearby?.has(url)) { this.decode(url); this.kick(); }
        this.pump();
      });
    }
  }
  decode(url) {
    const b = this.blobs.get(url);
    if (!b || this.bitmaps.has(url)) return;
    this.bitmaps.set(url, null);
    createImageBitmap(b).then((bmp) => {
      this.bitmaps.set(url, bmp);
      for (const [k, old] of this.bitmaps) {
        if (this.bitmaps.size <= KEEP) break;
        if (this.nearby?.has(k)) continue;
        old?.close();
        this.bitmaps.delete(k);
      }
      this.shown = null;
      this.kick();
    }, () => this.bitmaps.delete(url));
  }

  // around the place: what to decode, and what of the full set to ask for (what it asked for elsewhere can wait)
  look(place) {
    const near = new Set(), full = [], dir = Math.sign(this.want - this.at) || 1;
    const add = (set, k) => {
      const p = Math.min(this.last, Math.max(0, Math.round(place / set.step) * set.step + k * set.step * dir));
      const url = this.url(set, p);
      near.add(url);
      return url;
    };
    for (const k of [0, 1, -1, 2, 3]) add(this.base, k);
    add(this.fine, 0);
    // (scrolled past at speed, the full set would only come in late: the base carries it)
    if (Math.abs(this.want - this.at) < 40) for (let k = 0; k < NEAR; k++) full.push(add(this.fine, k));
    this.nearby = near;
    for (const url of near) this.decode(url);
    if (this.woken) {
      // playing: the base for the next stretch first - never a hole - then as much of the full set
      const first = [], later = [];
      if (this.playing) for (let p = Math.ceil(place); p < Math.min(this.last, place + LEAD); p++) {
        if (p % this.base.step === 0) first.push(this.url(this.base, p));
        if (p % this.fine.step === 0) later.push(this.url(this.fine, p));
      }
      const rest = this.queue.filter((u) => u.includes(`/${this.base.dir}/`));
      this.queue = [...new Set([...first, ...full, ...later, ...rest])].filter((u) => !this.blobs.has(u));
      this.pump();
    }
  }

  // ---------------------------------------------------------------- the place
  // p: 0..1 of the film
  go(p, jump = false) {
    if (!this.ready) return;
    this.want = p * this.last;
    if (jump) this.at = this.want;
    if (p > 0 && !this.woken) this.wake(true);
    this.kick();
  }
  kick() { if (!this.frame && this.ready) this.frame = requestAnimationFrame((t) => this.tick(t)); }
  tick(now) {
    this.frame = 0;
    const dt = Math.min(50, now - (this.then ?? now) || 16);
    const gap = this.want - this.at;
    this.at = Math.abs(gap) < 0.3 ? this.want : this.at + gap * (1 - Math.exp(-dt / SETTLE));
    const moving = this.at !== this.want;
    this.then = moving ? now : undefined;
    this.look(this.at);
    this.draw();
    if (moving) this.kick();
    clearTimeout(this.rest);
    if (!moving && this.sharp && this.woken) this.rest = setTimeout(() => {
      const url = this.url(this.sharp, Math.round(this.at / this.sharp.step) * this.sharp.step);
      this.nearby.add(url);
      if (this.blobs.get(url)) this.decode(url); else { this.ask(url, true); this.pump(); }
    }, 140);
  }

  // the best picture here for the place: the sharp one at rest, the one of the full set, else the nearest of all
  pick() {
    const place = Math.round(this.at);
    if (this.at === this.want && this.sharp) {
      const bmp = this.bitmaps.get(this.url(this.sharp, Math.round(place / this.sharp.step) * this.sharp.step));
      if (bmp) return bmp;
    }
    for (const reach of [0, 1, 2]) for (const s of reach ? [-reach, reach] : [0]) {
      const p = place + s * this.fine.step;
      const bmp = p >= 0 && p <= this.last && this.bitmaps.get(this.url(this.fine, p));
      if (bmp) return bmp;
    }
    const mid = Math.round(place / this.base.step);
    const most = Math.ceil(this.last / this.base.step);
    for (let k = 0; k <= most; k++) for (const i of k ? [mid - k, mid + k] : [mid]) {
      if (i < 0 || i > most) continue;
      const url = this.url(this.base, i * this.base.step), bmp = this.bitmaps.get(url);
      if (bmp) return bmp;
      if (this.blobs.get(url)) { this.nearby.add(url); this.decode(url); return null; }
    }
    return null;
  }
  draw() {
    // (at the very start the page's own still is the sharpest there is)
    this.canvas.classList.toggle('on', this.at > 0 && this.canvas.classList.contains('on'));
    const bmp = this.at > 0 ? this.pick() : null;
    if (!bmp) { if (!this.at) this.shown = null; return; }
    if (bmp === this.shown) return;
    this.shown = bmp;
    const k = this.canvas.width / this.w;
    let { x, y, w, h } = pictureRect(this.w, this.h);
    // (the upright set is the slice of the same picture round its subject)
    if (bmp.width < bmp.height) { const cut = h * bmp.width / bmp.height; x += w * SUBJECT - cut / 2; w = cut; }
    this.g.imageSmoothingQuality = 'high';
    this.g.drawImage(bmp, x * k, y * k, w * k, h * k);
    this.canvas.classList.add('on');
    this.drawn?.();
    this.onPicture?.(bmp);
  }
  // which text goes with the place
  beat() {
    let i = 0;
    while (i + 1 < this.beats.length && this.want >= this.beats[i + 1]) i++;
    return i;
  }
}
