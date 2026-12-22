// The film plays by itself: the first scroll down from the top sets it going, through to the editor. From then on the
// page scrolls as any other. It is only the page's own scroll moved along, so everything that follows the scroll
// (stage.js) knows nothing of it. A new turn of the wheel, a touch, a key or a click hands it back at once.
const FILM_MS = 24000, PANEL_MS = 1500;
const GESTURE_GAP = 220;            // ms without wheel events that end a gesture (a trackpad's glide sends them for a while)
const SETTLE_MS = 1200;             // the turns of the wheel that follow the first at once belong to it
const WAIT_MS = 3000;               // how long it stays on the film's last picture for the 3D view, at most
const START_KEYS = new Set(['ArrowDown', 'PageDown', ' ']);

// marks() -> { film, end }: where the film ends and where the editor is in place, px of scroll; ready(): the 3D view is
// there to take over; onPlay(on)
export function autoplay({ marks, ready, onPlay }) {
  let state = 'idle';                                       // idle, playing, done
  let y = 0, then = 0, begun = 0, waited = 0, lastWheel = 0, touchY = null;
  const atTop = () => scrollY < innerHeight * 0.5;

  function start() {
    if (state !== 'idle') return;
    state = 'playing';
    y = scrollY;
    begun = then = performance.now();
    onPlay(true);
    requestAnimationFrame(tick);
  }
  function stop() {
    if (state === 'playing') onPlay(false);
    state = 'done';
    for (const [type, f] of Object.entries(on)) removeEventListener(type, f);
  }
  function tick(now) {
    if (state !== 'playing') return;
    const dt = Math.min(120, now - then), { film, end } = marks();
    then = now;
    // (moved by something else: the scroll bar, a link)
    if (Math.abs(scrollY - y) > innerHeight * 0.6) { stop(); return; }
    y = Math.max(y, scrollY);                               // (what is left of a swipe's own glide counts)
    if (y < film) {
      const pace = Math.min(1, (now - begun) / 700);        // (it sets off gently)
      y = Math.min(film, y + film * dt / FILM_MS * pace);
    } else if (!ready() && waited < WAIT_MS) waited += dt;
    else {
      const left = (end - y) / (end - film);
      y = Math.min(end, y + (end - film) * dt / PANEL_MS * Math.min(1.6, 0.12 + 4 * Math.min(left, 1.05 - left)));
    }
    scrollTo({ top: y, behavior: 'instant' });
    if (y >= end - 0.5) stop(); else requestAnimationFrame(tick);
  }

  const on = {
    wheel(e) {
      if (e.ctrlKey) return;
      const now = performance.now(), same = now - lastWheel < GESTURE_GAP || now - begun < SETTLE_MS;
      lastWheel = now;
      if (state === 'idle') {
        if (e.deltaY <= 0) return;
        if (!atTop()) { stop(); return; }
        e.preventDefault();
        start();
      } else if (same && e.deltaY > 0) e.preventDefault();  // (the rest of the gesture that started it)
      else stop();
    },
    touchstart(e) { if (state === 'playing') stop(); else touchY = e.touches[0].clientY; },
    // (a swipe scrolls as always; it goes on by itself once the finger is up)
    touchend(e) { if (state === 'idle' && touchY - e.changedTouches[0].clientY > 24 && atTop()) start(); },
    keydown(e) {
      if (state === 'playing') { stop(); return; }
      if (!START_KEYS.has(e.key) || e.shiftKey || !atTop() || e.target.closest?.('a, button, input, select, textarea')) return;
      e.preventDefault();
      start();
    },
    pointerdown(e) { if (state === 'playing' && e.pointerType !== 'touch') stop(); },
  };
  addEventListener('wheel', on.wheel, { passive: false });
  for (const type of ['touchstart', 'touchend', 'keydown', 'pointerdown']) addEventListener(type, on[type], { passive: type !== 'keydown' });
}
