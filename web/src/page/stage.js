// The stage: the picture that stays while the page goes by. First the film; then, in the very same place, the 3D view -
// the film's last picture is where the 3D view's camera starts, and the scroll takes it from there to the framing the
// editor works in while the panel comes up beside it (on a phone, over its lower part). All of it follows the page's
// scroll, down and back up; the first time it scrolls by itself (autoplay.js).
import { $, CALM, NARROW, afterFrame } from '../core/dom.js';
import { S } from '../core/state.js';
import { viewer, startEngine, startViewer, fetchFirst } from '../core/engine.js';
import { breeze } from '../core/sound.js';
import { Film, pictureRect } from './film.js';
import { autoplay } from './autoplay.js';

// The camera of the film's last picture (scripts/blender/scroll.py, the key at END), in the model's mm: a 38 mm lens on
// a 36 mm sensor, shifted 13 % of the picture's width to the side
const LENS = 38, SENSOR = 36, SHIFT = 0.13;
const LAST_SHOT = {
  eye: { x: -580, y: -1300, z: -60 }, target: { x: 100, y: 100, z: -40 },
  fov: 2 * Math.atan(SENSOR * 9 / 16 / 2 / LENS) * 180 / Math.PI,
  rect: (w, h) => { const r = pictureRect(w, h); return { ...r, x: r.x + r.w * SHIFT }; },
};
const FOLLOW = 110;                 // ms the camera takes to catch up with the scroll
const QUICKEST = 800;               // ms the whole way takes at least (the 3D view ready late, a jump)

// ready: the editor is there (its product, its settings); onPicture: a picture of the film was drawn
export function startStage({ ready, onPicture }) {
  const root = document.documentElement, stage = $('#stage'), space = $('#reel'), panel = $('#configurator');
  const beats = [...document.querySelectorAll('.beats > li')];
  const film = new Film($('#film'), onPicture);
  let W = 0, H = 0, end = 0, way = 1, dock = 0;

  // ---------------------------------------------------------------- sizes
  function measure() {
    W = stage.clientWidth;
    H = stage.clientHeight;
    end = space.offsetHeight;
    const css = getComputedStyle(root);
    const px = (name) => parseFloat(css.getPropertyValue(name)) || 0;
    const head = $('.top').offsetHeight;
    dock = NARROW.matches ? Math.round(innerHeight * px('--dock') / 100) : 0;
    root.style.setProperty('--dock-px', `${dock}px`);
    // (the way the panel comes: up to the header, on a phone up to the foot of the docked view)
    way = Math.max(1, H - (dock || head));
    insets = () => (root.classList.contains('view-full') ? {} : dock ? { top: head, bottom: docked ? 0 : H - dock } : { top: head, right: W - panel.offsetLeft });
  }
  let insets = () => ({}), docked = false;

  // ---------------------------------------------------------------- the scroll
  let film01 = 0, over = 0, last = { y: scrollY, at: performance.now() };
  const toggle = (name, on) => { if (root.classList.contains(name) !== on) root.classList.toggle(name, on); };
  function place() {
    const y = Math.max(0, scrollY), jump = Math.abs(y - last.y) > H * 1.5;
    const now = performance.now();
    if (!jump) breeze(Math.abs(y - last.y) / H * 1000 / Math.max(8, now - last.at), y > last.y);
    clearTimeout(place.calm);
    place.calm = setTimeout(() => breeze(0), 140);
    last = { y, at: now };
    // (the page's place comes rounded: within a pixel of the end is the end)
    film01 = end ? Math.min(1, (y + 1) / end) : 1;
    if (!y) film01 = 0;
    over = Math.min(1, Math.max(0, (y - end) / way));
    film.go(film01, jump);
    toggle('in-film', film01 < 1);
    toggle('working', over > 0.97);
    if (docked !== (dock > 0 && over >= 1)) {
      docked = !docked;
      toggle('docked', docked);
      viewer?.setInsets(insets());
    }
    const b = film.beat();
    beats.forEach((el, i) => { if (el.classList.contains('on') !== (i === b)) el.classList.toggle('on', i === b); });
    // the 3D view: made while the film's second half plays (or at once, further down); the engine, when it is worked with
    if (film01 > 0.5) ahead();
    if (over > 0.5) ready.then(startEngine);
    kick();
  }
  let asked = false;
  function ahead() {
    if (asked) return;
    asked = true;
    ready.then(() => {
      if (!/=/.test(location.hash)) fetchFirst();
      S.wantRender = true;
      startViewer();
    });
  }

  // ---------------------------------------------------------------- from the film to the 3D view
  let live = false, k = 0, frame = 0, then = 0, since = 0;
  const kick = () => { if (!frame) { then = performance.now(); frame = requestAnimationFrame(tick); } };
  function tick(now) {
    frame = 0;
    const has = !!viewer?.model && !viewer.compiling;
    const here = over > 0 || (film01 === 1 && film.ended);
    if (!live && has && here) {
      // on the film's last picture, to the pixel; seen there first, then on its way
      live = true;
      k = 0;
      since = now;
      if (!CALM.matches) viewer.blend(0);
      // (shown once that frame is drawn)
      afterFrame().then(() => stage.classList.toggle('live', live));
    } else if (live && (CALM.matches ? over === 0 : film01 < 0.995)) {
      live = false;
      stage.classList.remove('live');
    }
    if (!live) {
      // (the film is about to reach its last picture: it says nothing when it does)
      if (has && film01 === 1 && !CALM.matches) frame = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(50, now - then);
    then = now;
    if (CALM.matches) k = 1;
    else if (now - since > 300) {
      const gap = over - k, step = gap * (1 - Math.exp(-dt / FOLLOW)), most = dt / QUICKEST;
      k = Math.abs(gap) < 0.0015 ? over : k + Math.max(-most, Math.min(most, step));
    }
    viewer.blend(k);
    if (k !== over || now - since <= 300) frame = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- the page's life
  measure();
  addEventListener('scroll', place, { passive: true });
  // the same place of the page in its new shape (a phone turned): the film's place kept, or the editor's
  let width = innerWidth;
  addEventListener('resize', () => {
    const was = { film01, past: last.y - end - way, y: last.y };
    measure();
    film.resize();
    if (innerWidth !== width && was.y > 0) scrollTo({ top: was.film01 < 1 ? was.film01 * end : end + way + Math.max(0, was.past), behavior: 'instant' });
    width = innerWidth;
    viewer?.setInsets(insets());
    place();
  });
  addEventListener('editor:viewer', () => {
    viewer.setShot(CALM.matches ? null : LAST_SHOT);
    viewer.setInsets(insets());
    const backdrop = $('.backdrop');
    viewer.onDraw = () => { backdrop.style.transform = `translateY(${Math.round(Math.max(-H, Math.min(2 * H, viewer.horizon())))}px)`; };
  });
  addEventListener('editor:full', () => viewer?.setInsets(insets()));
  addEventListener('editor:model', kick);
  addEventListener('editor:noview', () => { live = false; stage.classList.add('live'); });
  // the first pass of pictures a moment after the page is there; all of them as soon as it scrolls
  const quiet = () => setTimeout(() => film.wake(), 1500);
  if (document.readyState === 'complete') quiet(); else addEventListener('load', quiet, { once: true });
  if (film.ready && !location.hash) autoplay({
    marks: () => ({ film: end, end: end + way }),
    ready: () => live,
    onPlay: (on) => { film.playing = on; },
  });
  place();
  return film;
}
