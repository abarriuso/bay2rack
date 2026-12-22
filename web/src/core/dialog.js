// The dialog the share card and the kit's last screen use: modal, the focus kept inside, Esc or the close button, the
// focus back where it was.
import './dialog.css';
import { t } from './i18n.js';
import { h, CALM } from './dom.js';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';
let open = null;
// content: nodes for the inside; returns { el, close }. Only one at a time (a new one replaces the old).
export function modal({ label, className = '', content, onClose }) {
  open?.close();
  const back = document.activeElement;
  const body = h('div', { className: 'sf-body' }, content);
  const el = h('dialog', { className: `sf-dialog ${className}`, 'aria-labelledby': label }, body);
  const root = document.documentElement.classList;
  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    if (el.open) el.close();
    el.remove();
    root.remove('dialog-open');
    if (open?.el === el) open = null;
    onClose?.();
    // the focus goes back to what opened it (if it is still on the page)
    if (back?.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
  };
  el.addEventListener('close', close);
  el.addEventListener('cancel', (e) => { e.preventDefault(); close(); });         // Esc
  // a tap on the dim backdrop closes it (the body fills the dialog, so only the backdrop is the dialog itself)
  el.addEventListener('click', (e) => { if (e.target === el) close(); });
  // Tab and Shift+Tab go round inside (showModal keeps the page inert; this keeps it off the browser's bar too)
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = [...el.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  document.body.append(el);
  root.add('dialog-open');
  if (CALM.matches) el.classList.add('calm');
  if (typeof el.showModal === 'function') el.showModal(); else el.setAttribute('open', '');
  // the first thing to press (the one marked autofocus), else the dialog's heading
  const first = el.querySelector('[autofocus]') ?? el.querySelector('h2');
  if (first) {
    if (!first.matches(FOCUSABLE)) first.setAttribute('tabindex', '-1');
    first.focus({ preventScroll: true });
  }
  open = { el, close };
  return open;
}
export const closeButton = (close) => h('button', { type: 'button', className: 'icon-btn sf-close', 'aria-label': t('sf_close'), onclick: close },
  h('span', { 'aria-hidden': 'true', textContent: '×' }));
