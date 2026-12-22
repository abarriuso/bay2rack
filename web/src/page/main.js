// The page: its header, its links, the film and the stage. The editor comes alongside, in a chunk of its own.
import '@fontsource-variable/archivo';
import '../core/editor.css';
import '../bay2rack/controls.css';
import './page.css';
import { texts } from '../bay2rack/strings.js';
import { t, lang, addTexts, setLang, applyI18n } from '../core/i18n.js';
import { BASE, $, CALM, store, stored } from '../core/dom.js';
import { useProduct } from '../core/product.js';
import { viewer } from '../core/engine.js';
import { initTooltips } from '../core/tooltip.js';
import { soundOn, setSound, sfx } from '../core/sound.js';
import { startStage } from './stage.js';

addTexts(texts);
const root = document.documentElement;
const files = import('../bay2rack/index.js').then(async ({ bay2rack }) => {
  const editor = await import('../core/editor.js');
  useProduct(bay2rack);
  await editor.startEditor(editor.modelFiles());
  return editor;
});

// ---------------------------------------------------------------- the bar of the browser
// it takes the colour of the top of the film as it goes, then the page's own
const bar = $('meta[name="theme-color"]');
const dot = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
let sampled = 0;
function tintBar(picture) {
  const now = performance.now();
  if (picture && now - sampled < 150) return;
  sampled = now;
  if (!picture || !root.classList.contains('in-film')) { bar.content = getComputedStyle(root).getPropertyValue(root.classList.contains('in-film') ? '--wall' : '--bg').trim(); return; }
  dot.drawImage(picture, 0, 0, picture.width, 2, 0, 0, 1, 1);
  bar.content = `rgb(${[...dot.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(' ')})`;
}

const film = startStage({ ready: files, onPicture: tintBar });
new MutationObserver(() => tintBar(null)).observe(root, { attributes: true, attributeFilter: ['class'] });

// ---------------------------------------------------------------- the theme and the language
// a change of the whole page crossfades, where the browser can
const crossfade = (change) => (document.startViewTransition && !CALM.matches && !document.hidden ? document.startViewTransition(change) : change());
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const wanted = () => (/^(dark|light)$/.test(stored('theme')) ? stored('theme') : systemDark.matches ? 'dark' : 'light');
async function applyTheme(theme) {
  if (root.dataset.theme === theme) return;
  const from = root.dataset.theme;
  root.dataset.theme = theme;
  const still = $('#still');
  for (const k of ['srcset', 'src']) still[k] = still[k].replaceAll(`/scroll/${from}/`, `/scroll/${theme}/`);
  viewer?.setTheme(theme);
  tintBar(null);
  await film.theme();
}
$('#theme').onclick = () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  store('theme', next);                                   // (only a choice is kept, not the system's theme of that day)
  crossfade(() => applyTheme(next));
};
systemDark.addEventListener('change', () => applyTheme(wanted()));

// the address says the language (/ or /es/), so a reload or a copied link keeps it; the key names the other one
function showLang() {
  const want = new URL(lang === 'es' ? 'es/' : './', BASE).pathname;
  if (location.pathname !== want) {
    // (the pictures still to come keep their address, which is written from the page's own)
    for (const img of document.images) for (const k of ['src', 'srcset']) if (img.getAttribute(k)) img[k] = img[k].replace(/[^\s,]+\.webp[^\s,]*/g, (u) => new URL(u, document.baseURI).href);
    history.replaceState(history.state, '', want + location.search + location.hash);
  }
  const key = $('#lang'), other = lang === 'es' ? 'en' : 'es';
  key.textContent = other.toUpperCase();
  key.lang = other;
  key.setAttribute('aria-label', other === 'es' ? 'Español' : 'English');
}
$('#lang').onclick = () => crossfade(async () => {
  setLang(lang === 'es' ? 'en' : 'es');
  showLang();
  showSound();
  (await files).relabelEditor();
});

// ---------------------------------------------------------------- sound: off until asked for
function showSound() {
  const key = $('#sound'), k = soundOn() ? 'sound_mute' : 'sound_unmute';
  key.setAttribute('aria-pressed', String(soundOn()));
  key.dataset.i18nTip = key.dataset.i18nAria = k;
  key.dataset.tip = t(k);
  key.setAttribute('aria-label', t(k));
}
$('#sound').onclick = () => { setSound(!soundOn()); showSound(); sfx.tap(true); };
// every key answers with a soft click, a little lower for what turns something off
document.addEventListener('click', (e) => {
  const k = e.target.closest?.('button, summary, input[type="checkbox"], a.btn');
  if (!k || k.disabled || k.id === 'sound') return;
  sfx.tap(!(k.getAttribute('aria-pressed') === 'true' || (k.type === 'checkbox' && !k.checked)));
}, true);

// ---------------------------------------------------------------- links within the page
// a place near is scrolled to; one far away (the other side of the film) is there at once
function goTo(el) {
  const far = Math.abs(el.getBoundingClientRect().top) > innerHeight * 2;
  const go = (behavior) => el.scrollIntoView({ behavior });
  if (far) crossfade(() => go('instant')); else go(CALM.matches ? 'instant' : 'smooth');
  // the focus goes along: the next Tab carries on from there
  if (!el.matches('a, button, [tabindex]')) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}
document.addEventListener('click', async (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const { build } = a.dataset;
  const el = build ? $('#configurator') : document.getElementById(a.hash.slice(1));
  if (!el) return;
  e.preventDefault();
  goTo(el);
  if (!build) return;
  await files;
  (await import('../core/edit.js')).loadBuild(build);
});

root.lang = lang;
applyI18n();
showLang();
showSound();
initTooltips($('#tip'));
// a link with settings opens on them, not on the film
if (/=/.test(location.hash)) $('#configurator').scrollIntoView({ behavior: 'instant' });
files.catch((e) => console.error(e));

// installable, and offline after the first visit (the service worker is only in the built site)
if ('serviceWorker' in navigator && !import.meta.env.DEV)
  addEventListener('load', () => navigator.serviceWorker.register(BASE + 'sw.js').catch(() => {}), { once: true });

// dev only: the state for the console, and what the pictures of the docs are made with (export-glb.js)
if (import.meta.env.DEV) files.then(() => import('../bay2rack/export-glb.js')).then(({ expose }) => expose());
