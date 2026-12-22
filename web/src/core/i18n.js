// The texts, in the language of the page. The core's own are in strings.js; the product adds its own over them.
import { texts } from './strings.js';

const dict = { en: { ...texts.en }, es: { ...texts.es } };
export function addTexts(more) {
  for (const l of Object.keys(dict)) Object.assign(dict[l], more[l]);
}

const saved = (() => { try { return localStorage.getItem('lang'); } catch { return null; } })();
// /es/ is the Spanish page (search engines index both); elsewhere your last choice, else the browser's language
export let lang = /\/es\/(index\.html)?$/.test(location.pathname) ? 'es'
  : (saved || navigator.language || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';

export function t(key, vars = {}) {
  const s = dict[lang][key] ?? dict.en[key] ?? key.replace(/^\w+:/, '');
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}
export const hasText = (key) => dict[lang][key] != null || dict.en[key] != null;

export function setLang(l) {
  lang = l;
  try { localStorage.setItem('lang', l); } catch { /* private mode */ }
  document.documentElement.lang = l;
  // (what was last said to a screen reader was in the other language: not left there to be read again)
  document.getElementById('announce')?.replaceChildren();
  applyI18n();
}

export function applyI18n(root = document) {
  // (the page comes with its words: the same ones written again would be painted again)
  root.querySelectorAll('[data-i18n]').forEach((el) => { const s = t(el.dataset.i18n); if (el.textContent !== s) el.textContent = s; });
  root.querySelectorAll('[data-i18n-tip]').forEach((el) => { el.dataset.tip = t(el.dataset.i18nTip); });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  root.querySelectorAll('[data-i18n-alt]').forEach((el) => { el.alt = t(el.dataset.i18nAlt); });
  root.querySelectorAll('[data-href-es]').forEach((el) => { el.href = lang === 'es' ? el.dataset.hrefEs : el.dataset.hrefEn; });
  if (root === document) {
    document.title = t('page_title');
    document.querySelector('meta[name="description"]')?.setAttribute('content', t('page_desc'));
  }
}
