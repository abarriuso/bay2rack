// The DOM helpers, and the ways a long job gives way to the page.
import { lang } from './i18n.js';

// the site root (the scripts sit in assets/ next to it; in dev, in src/core/): the same bundle serves / and /es/
export const BASE = new URL(/* @vite-ignore */ import.meta.env.DEV ? '../../' : '../', import.meta.url).href;
export const CALM = matchMedia('(prefers-reduced-motion: reduce)');       // motion off, if the system asks
export const NARROW = matchMedia('(max-width: 900px) and (max-aspect-ratio: 1/1)');   // one column (the same query as in editor.css)

export const $ = (s) => document.querySelector(s);
export const h = (tag, { dataset, ...props } = {}, ...kids) => {
  // aria-* (and role) are attributes, not properties (everywhere)
  const aria = Object.entries(props).filter(([k]) => k.startsWith('aria-') || k === 'role');
  for (const [k] of aria) delete props[k];
  const e = Object.assign(document.createElement(tag), props);
  for (const [k, x] of aria) e.setAttribute(k, x);
  if (props.type === 'number') e.inputMode = 'decimal';          // the number keyboard on a phone
  if (dataset) for (const [k, x] of Object.entries(dataset)) if (x != null) e.dataset[k] = x;
  e.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return e;
};
export const svgEl = (markup) => { const s = h('span', { className: 'ico' }); s.innerHTML = markup; return s; };
export const num = (x, d = 1) => Number(x).toLocaleString(lang, { maximumFractionDigits: d });

// localStorage, where there is one (private windows may have none)
export const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
export const store = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

// Just after the next frame is drawn: what runs there has the whole frame before the next one to itself. (A hidden tab
// draws no frames: the job waits until it is seen again.)
export const afterFrame = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0)));
// The page's idle time between two frames, or after `most` ms anyway
export const idleMoment = (most = 200) => new Promise((ok) => {
  if (window.requestIdleCallback) requestIdleCallback(() => ok(), { timeout: most });
  else setTimeout(ok, 0);
});
// A long job as a loop of small steps: a few ms of them per frame (`budget`), never a long task. A step that is a
// generator is taken a yield at a time.
export async function sliced(steps, budget = 6) {
  let t = performance.now();
  const turn = async () => { if (performance.now() - t > budget) { await afterFrame(); t = performance.now(); } };
  for (const step of steps) {
    await turn();
    const r = step();
    if (r && typeof r.next === 'function') while (!r.next().done) await turn();
  }
}
