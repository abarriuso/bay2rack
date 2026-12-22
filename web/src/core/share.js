// Sharing a build: its link (copied at once), and a picture card of it (1200 x 630, drawn in the page from the 3D view)
// to send with the system's share sheet or to save.
import { product } from './product.js';
import { t, lang } from './i18n.js';
import { BASE, h } from './dom.js';
import { S } from './state.js';
import { hashString, shortHash } from './hash.js';
import { viewer } from './engine.js';
import { setStatus } from './status.js';
import { modal, closeButton } from './dialog.js';

// ---------------------------------------------------------------- the link
// a ready-made build has its own page (its picture in link previews, in the page's language); anything else, the short link
function shareUrl() {
  const known = Object.entries(product.builds).find(([, v]) => hashString({ ...S.defaults, ...v }) === hashString());
  return known ? `${BASE}${lang === 'es' ? 'es/' : ''}m/${product.slug(known[0])}/` : location.href.split('#')[0] + shortHash();
}

// ---------------------------------------------------------------- the 3D picture
// The view drawn once more, at the card's size and framed for it (the camera's direction kept), read back at once
// (the canvas keeps no copy of its frames, so it is read in the same task as the render). The outlines of the steps
// are left out. Everything is put back as it was; the next frame draws the page's view again.
function snapshot(w, hgt) {
  const v = viewer;
  if (!v?.model || !v.whole) return null;
  const r = v.renderer, cam = v.camera, ctl = v.controls;
  const pr = r.getPixelRatio();
  const saved = { fov: cam.fov, pos: cam.position.clone(), target: ctl.target.clone(), near: cam.near, far: cam.far };
  const marks = [...v.marks].map((m) => [m, m.visible]);
  try {
    for (const [m] of marks) m.visible = false;
    r.setPixelRatio(1);
    v.composer.setPixelRatio?.(1);
    r.setSize(w, hgt, false);
    v.composer.setSize(w, hgt);
    cam.clearViewOffset();
    cam.aspect = w / hgt;
    const box = v.focus ?? v.whole;
    const center = box.getCenter(cam.position.clone());
    const radius = box.getSize(cam.position.clone()).length() / 2;
    const vHalf = (cam.fov / 2) * Math.PI / 180;
    const half = Math.min(vHalf, Math.atan(Math.tan(vHalf) * cam.aspect));
    const dist = radius / Math.sin(half) * 0.82;
    const dir = saved.pos.clone().sub(saved.target).normalize();
    cam.position.copy(center).addScaledVector(dir, dist);
    cam.near = dist / 100;
    cam.far = dist * 30;
    cam.lookAt(center);
    cam.updateProjectionMatrix();
    v.composer.render();
    const c = h('canvas', { width: w, height: hgt });
    const g = c.getContext('2d');
    // (the view sees through to its studio, the page's: painted under it here as editor.css has it)
    const css = getComputedStyle(document.documentElement);
    const st = g.createRadialGradient(w / 2, hgt * 0.72, 0, w / 2, hgt * 0.72, Math.hypot(w * 0.65, hgt * 0.8));
    st.addColorStop(0, css.getPropertyValue('--stage-in').trim());
    st.addColorStop(1, css.getPropertyValue('--stage-out').trim());
    g.fillStyle = st;
    g.fillRect(0, 0, w, hgt);
    g.drawImage(r.domElement, 0, 0);
    return c;
  } catch (e) {
    console.warn(e);
    return null;
  } finally {
    r.setPixelRatio(pr);
    v.composer.setPixelRatio?.(pr);
    cam.position.copy(saved.pos);
    cam.near = saved.near;
    cam.far = saved.far;
    cam.lookAt(saved.target);
    for (const [m, vis] of marks) m.visible = vis;
    v.size = null;                    // (its buffers were another size meanwhile: made anew)
    v.resize();                       // (the page's size and aspect again, and a new frame)
  }
}

// ---------------------------------------------------------------- the card
const CARD_W = 1200, CARD_H = 630, IMG_W = 760;
const FACE = '"Archivo Variable", system-ui, sans-serif';
async function drawCard(shot, facts) {
  // the site's face, loaded before it is drawn (the page may not have used every weight yet)
  await Promise.race([
    Promise.all([700, 600, 400].map((w) => document.fonts?.load(`${w} 32px "Archivo Variable"`))),
    new Promise((ok) => setTimeout(ok, 1500)),
  ]).catch(() => {});
  const css = getComputedStyle(document.documentElement);
  const col = (n) => css.getPropertyValue(n).trim();
  const c = h('canvas', { width: CARD_W, height: CARD_H });
  const g = c.getContext('2d');
  g.fillStyle = col('--bg');
  g.fillRect(0, 0, CARD_W, CARD_H);
  // the picture: the 3D view, cut to fill its side
  if (shot) {
    const s = Math.max(IMG_W / shot.width, CARD_H / shot.height);
    const sw = IMG_W / s, sh = CARD_H / s;
    g.imageSmoothingQuality = 'high';
    g.drawImage(shot, (shot.width - sw) / 2, (shot.height - sh) / 2, sw, sh, 0, 0, IMG_W, CARD_H);
  } else {
    g.fillStyle = col('--stage-out');
    g.fillRect(0, 0, IMG_W, CARD_H);
  }
  // the column: the case, the facts, the address
  const X = IMG_W + 44, W = CARD_W - X - 40;
  const text = (s, y, font, colour, max = W) => {
    g.font = `${font} ${FACE}`;
    g.fillStyle = colour;
    let x = s;
    while (x.length > 1 && g.measureText(x).width > max) x = x.slice(0, -2) + '…';
    g.fillText(x, X, y);
  };
  text(product.name, 78, '700 34px', col('--ink'));
  text(t('card_line'), 110, '400 19px', col('--ink-2'));
  facts.rows.forEach(([label, value], i) => {
    const y = 196 + i * 86;
    text(label, y, '400 18px', col('--ink-2'));
    text(value, y + 34, '600 30px', col('--ink'));
  });
  text(new URL(product.site).host, CARD_H - 48, '600 20px', col('--accent'));
  return c;
}

const toBlob = (c) => new Promise((resolve) => c.toBlob(resolve, 'image/png'));

// the card for the build on screen: its PNG (null when the browser cannot make one)
async function shareCard(facts) {
  const scale = matchMedia('(max-width: 900px)').matches ? 1.5 : 2;    // drawn larger, then down: smooth edges
  return toBlob(await drawCard(snapshot(Math.round(IMG_W * scale), Math.round(CARD_H * scale)), facts));
}

// ---------------------------------------------------------------- the share button
export async function share() {
  const url = shareUrl();
  // the link goes to the clipboard at once (still inside the click: Safari asks for that)
  let copied = false;
  try { await navigator.clipboard.writeText(url); copied = true; setStatus(t('copied'), 'ok', true); } catch { /* the field below has it */ }
  openShare(url, copied);
}

function openShare(url, copied) {
  const facts = product.card(S.values);
  let blobUrl = null;
  let file = null;
  const note = h('p', { className: 'sf-note', role: 'status', textContent: copied ? t('copied') : '' });
  const field = h('input', { className: 'sf-url', type: 'text', readOnly: true, value: url, id: 'sfUrl', spellcheck: false,
    onfocus: (e) => e.target.select() });
  const copy = h('button', { type: 'button', className: 'btn', textContent: t('sf_copy'),
    onclick: async () => {
      try { await navigator.clipboard.writeText(url); note.textContent = t('copied'); }
      catch { field.focus(); field.select(); note.textContent = t('sf_copyManual'); }
    } });
  const img = h('img', { className: 'sf-img', alt: '', width: CARD_W, height: CARD_H, hidden: true });
  const frame = h('div', { className: 'sf-frame', 'aria-busy': 'true' }, img,
    h('span', { className: 'sf-wait', textContent: t('sf_making') }));
  const sendBtn = h('button', { type: 'button', className: 'btn primary', textContent: t('sf_send'), hidden: true, disabled: true,
    onclick: async () => {
      try { await navigator.share({ files: [file], title: t('sf_shareTitle'), text: `${t('sf_shareText')} ${url}`, url }); }
      catch (e) { if (e?.name !== 'AbortError') note.textContent = t('sf_shareFailed'); }
    } });
  const save = h('a', { className: 'btn', download: facts.file, textContent: t('sf_save'), 'aria-disabled': 'true' });
  // (until the picture is ready the link goes nowhere)
  save.addEventListener('click', (e) => { if (!blobUrl) e.preventDefault(); });
  const { close } = modal({
    label: 'sfShareTitle', className: 'sf-share',
    onClose: () => { if (blobUrl) URL.revokeObjectURL(blobUrl); },
    content: [
      h('header', { className: 'sf-head' },
        h('h2', { id: 'sfShareTitle', textContent: t('sf_shareHead') }),
        closeButton(() => close())),
      frame,
      h('div', { className: 'sf-link' },
        h('label', { className: 'sr-only', htmlFor: 'sfUrl', textContent: t('sf_link') }), field, copy),
      note,
      h('div', { className: 'sf-actions' }, sendBtn, save),
    ],
  });
  // the picture: made after the dialog is up (the click stays quick)
  setTimeout(async () => {
    let blob = null;
    try { blob = await shareCard(facts); } catch (e) { console.warn(e); }
    if (!frame.isConnected) return;
    frame.removeAttribute('aria-busy');
    frame.querySelector('.sf-wait')?.remove();
    if (!blob) { frame.append(h('span', { className: 'sf-wait', textContent: t('sf_noCard') })); save.hidden = true; return; }
    blobUrl = URL.createObjectURL(blob);
    img.src = blobUrl;
    img.alt = facts.alt;
    img.hidden = false;
    save.href = blobUrl;
    save.removeAttribute('aria-disabled');
    // the system's share sheet, with the picture, where the browser can share files (phones, mostly)
    try {
      file = new File([blob], facts.file, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { sendBtn.hidden = false; sendBtn.disabled = false; }
    } catch { /* no File constructor: the download is there */ }
  }, 16);
}
