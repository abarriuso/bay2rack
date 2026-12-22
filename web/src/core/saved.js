// Your builds, kept in this browser: a name, the settings (as in a link) and the day.
import { product } from './product.js';
import { t } from './i18n.js';
import { $, h, stored, store } from './dom.js';
import { S } from './state.js';
import { hashString } from './hash.js';
import { loadLink } from './edit.js';

const all = () => { try { return JSON.parse(stored('saved') || '[]'); } catch { return []; } };
const keep = (list) => { store('saved', JSON.stringify(list)); renderSaved(); };

export function renderSaved() {
  const list = all(), here = hashString();
  const name = h('input', { type: 'text', className: 'text', maxLength: 40, 'aria-label': t('savedName'),
    placeholder: product.describe({ ...S.values, part: 'assembly' }).slice(0, 40) });
  const save = () => keep([{ name: name.value.trim() || name.placeholder, hash: here, at: new Date().toISOString().slice(0, 10) },
    ...list.filter((x) => x.hash !== here)].slice(0, 30));
  $('#saved').replaceChildren(
    h('form', { className: 'saved-new', onsubmit: (e) => { e.preventDefault(); save(); } }, name,
      h('button', { type: 'submit', className: 'btn', textContent: t('savedSave') })),
    ...(list.length ? [h('ul', { className: 'saved-list' }, list.map((x) => h('li', { className: x.hash === here ? 'on' : '' },
      h('button', { type: 'button', className: 'link', textContent: x.name, ...(x.hash === here ? { 'aria-current': 'true' } : {}),
        onclick: () => loadLink(x.hash) }),
      h('time', { textContent: x.at }),
      h('button', { type: 'button', className: 'icon-btn small', 'aria-label': `${t('savedDelete')}: ${x.name}`, textContent: '×',
        onclick: () => keep(list.filter((y) => y !== x)) }))))] : []));
}
