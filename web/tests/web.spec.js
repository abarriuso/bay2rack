// The web generator in a browser: the page, the Spanish page, the share pages, the editor with real OpenSCAD renders,
// the piece view, undo, short links and the kit. Each one guards something that broke once.
import { test, expect, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { modelSum } from '../scripts/scad-sum.mjs';

// the engine is ready and the last render is shown ("Rendered in 1.2 s")
const rendered = (page) => expect(page.locator('#status')).toHaveText(/Rendered in|Generado en/);
// errors in the console (a failed resource of the dev tools aside)
function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

test('the page has its words before any script, and the files search engines read', async ({ page, request }) => {
  const html = await (await request.get('/')).text();
  expect(html).toContain('Printed parts for the 5.25" bays of an old PC case');
  expect(html).toContain('hreflang="es"');
  expect(html).toContain('"@type": "SoftwareApplication"');
  expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap:');
  expect(await (await request.get('/sitemap.xml')).text()).toContain('/es/');
  expect((await request.get('/manifest.webmanifest')).ok()).toBeTruthy();
  expect((await request.get('/sw.js')).ok()).toBeTruthy();
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('Bay2Rack');
  expect(errors).toEqual([]);
});

test('/es/ is Spanish, its scripts and images load from one folder up', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/es/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.locator('.lead')).toHaveText(/Piezas impresas para las bahías/);
  await expect(page.locator('#steps .step h4').first()).toHaveText(/¿Qué quieres poner/);
  expect(errors).toEqual([]);
});

test('the film follows the scroll: each text comes in at its frames', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('#film')).toHaveClass(/live/);
  await expect(page.locator('.beat.on h1')).toHaveText('Bay2Rack');
  await page.evaluate(() => {
    const f = document.querySelector('#film'), st = f.querySelector('.film-stage');
    document.documentElement.style.scrollBehavior = 'auto';
    // (the film's own stretch: its length less the coda's, where the stage closes and the PC is built)
    const span = f.offsetHeight - st.offsetHeight - f.querySelector('.film-coda').offsetHeight - f.querySelector('.film-assemble').offsetHeight;
    window.scrollTo(0, f.offsetTop + span * 0.4);
  });
  await expect(page.locator('.beat.on h2')).toHaveText(/One module per slot/);
  await expect(page.locator('.beat.on')).toHaveCount(1);
  expect(errors).toEqual([]);
});

// The big frames (1600 px, one for every frame of the film: 21 MB) are asked for around the scroll position only: a
// visitor who never scrolls the film gets a first stretch of them, one who does gets the ones on the way. From the
// second text on, the header's key skips the film.
test('a film nobody scrolls stays light, and can be skipped', async ({ page }) => {
  const fine = new Set();
  page.on('request', (r) => { if (/\/scroll\/\w+\/1600\//.test(r.url())) fine.add(r.url()); });
  await page.goto('/');
  await expect(page.locator('#film')).toHaveClass(/live/);
  await page.waitForTimeout(2500);
  expect(fine.size).toBeGreaterThan(0);
  expect(fine.size).toBeLessThan(60);
  expect([...fine][0]).toMatch(/\.webp\?v=\w+$/);          // (under the film's version: kept long, new after an encode)
  await page.evaluate(() => {
    const f = document.querySelector('#film');
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, f.offsetTop + (f.offsetHeight - innerHeight) * 0.45);
  });
  await expect(page.locator('#film')).toHaveClass(/rolling/);
  await expect.poll(() => fine.size).toBeGreaterThan(60);
  expect(fine.size).toBeLessThan(400);
  await page.locator('.top-actions a[href="#configurator"]').click();
  await expect(page.locator('#film')).toHaveClass(/merged/);
  await expect(page.locator('#configurator')).toBeInViewport({ ratio: 0.9 });
});

// A visitor who only looks at the first picture: the OpenSCAD engine (11 MB) is not downloaded, the page does not
// jump (the configurator once went to the top of the screen and back, unseen: a layout shift of 1.7), and the still
// is the one of the theme (the dark one once came first, for everybody), asked for once.
test('a page nobody scrolls loads no engine, does not shift, and shows its own theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const asked = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname + new URL(r.url()).search));
  await page.addInitScript(() => {
    window.__shift = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shift += e.value; })
      .observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('/');
  await expect(page.locator('#view canvas')).toHaveCount(1, { timeout: 30_000 });   // (the 3D view is in)
  await page.waitForTimeout(6000);                                // (the engine used to come some 4 s after them)
  expect(asked.filter((u) => /openscad/.test(u))).toEqual([]);
  expect(await page.evaluate(() => window.__shift)).toBeLessThan(0.1);
  // (the still of the size the screen needs, and the film's first frame that same picture: one download of it)
  expect(await page.locator('.film-still').evaluate((i) => i.currentSrc)).toMatch(/\/scroll\/light\/\w+\/0001\.webp\?v=\w+$/);
  expect(asked.filter((u) => /\/scroll\/\w+\/\w+\/0001\.webp/.test(u))).toHaveLength(1);
});

// a phone: an iPhone's screen and touch (in Chromium: Safari itself only on a real one). The big headings once ran off
// the side, and the film once drew at four times the pixels its frames have.
test.describe('on a phone', () => {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices['iPhone 14'];
  test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test('nothing is wider than the screen, the film plays and its first text shows', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await expect(page.locator('#film')).toHaveClass(/live/);
    await expect(page.locator('.beat.on h1')).toHaveText('Bay2Rack');
    await expect(page.locator('.beat.on h1')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.beat.on .cta .btn').first()).toBeInViewport({ ratio: 1 });
    // the canvas is no bigger than the film's largest frames need (as tall as they are at most: a phone's screen is
    // cut from them), within a phone's budget - and sharper than the reel's own frames on a 3x screen
    const [cw, ch] = await page.locator('#filmCanvas').evaluate((c) => [c.width, c.height]);
    const sizes = await page.evaluate(() => JSON.parse(document.getElementById('filmMeta').textContent).sizes);
    expect(ch).toBeLessThanOrEqual(Math.max(...sizes.map((s) => s.h)));
    expect(cw * ch).toBeLessThanOrEqual(4.2e6);
    expect(ch).toBeGreaterThan(900);
    const overflow = () => page.evaluate(() => {
      const wide = [...document.querySelectorAll('.beat h1, .beat h2, .band h2, .build h2:not(.build-head h2), .foot-mark')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);
      return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, wide };
    });
    for (const width of [320, 375, 390, 430]) {
      await page.setViewportSize({ width, height: viewport.height });
      expect(await overflow(), `${width} px`).toEqual({ page: 0, wide: [] });
    }
    expect(errors).toEqual([]);
  });

  // A build picked under the configurator once left the page a few px short of it, the film's last text still on top.
  test('a build of the gallery opens in the configurator, and nothing takes the page off it', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await expect(page.locator('#film')).toHaveClass(/live/);
    await page.locator('.beat.on .cta .btn.ghost').click();
    await page.locator('.gallery .load').first().click();
    const there = async () => {
      await expect(page.locator('#film')).toHaveClass(/merged/);
      await expect(page.locator('html')).toHaveClass(/\blocked\b/);
      expect(Math.abs(await page.evaluate(() => document.querySelector('.workbench').getBoundingClientRect().top))).toBeLessThanOrEqual(8);
    };
    await there();
    // the keyboard or a screen reader on the keys at the top of the view: the page stays on the configurator
    for (const key of ['#tabs .tab', '#viewUp', '#viewFull']) {
      await page.locator(key).first().evaluate((el) => el.focus());
      await page.waitForTimeout(400);
      await there();
    }
    // one key for the kit, on the screen all the way down the steps
    await page.locator('.panel').evaluate((el) => { el.scrollTop = 1e6; });
    await expect(page.locator('#kitBar')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#kit')).toBeHidden();
    // the 3D view keeps its height as the steps scroll: what is read does not move by itself
    const tall = () => page.locator('.viewer').evaluate((el) => el.offsetHeight);
    const before = await tall();
    await page.locator('.panel').evaluate((el) => { el.scrollTop = 260; });
    await page.waitForTimeout(500);
    expect(await tall()).toBe(before);
    expect(errors).toEqual([]);
  });

  // A thumb's flings, with their glide: a phone busy with the 3D view had it a screen past the configurator, in the builds.
  test('flung down the film, the page ends at the configurator', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#film')).toHaveClass(/live/);
    await page.waitForTimeout(1500);
    const cdp = await page.context().newCDPSession(page);
    const fling = async (from, by) => {
      let t = Date.now() / 1000;
      const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: t, touchPoints: y == null ? [] : [{ x: 195, y }] });
      await touch('touchStart', from);
      for (let i = 1; i <= 9; i++) { t += 0.012; await touch('touchMove', from + by * (i / 9) ** 1.6); await page.waitForTimeout(8); }
      t += 0.004;
      await touch('touchEnd');
    };
    const top = () => page.evaluate(() => Math.round(document.querySelector('.workbench').getBoundingClientRect().top));
    let past = 0;
    for (let i = 0; i < 6 && !(await page.locator('html.locked').count()); i++) {
      await fling(560, -400);
      await page.waitForTimeout(1500);
      past = Math.min(past, await top());
    }
    await expect(page.locator('html')).toHaveClass(/\blocked\b/);
    expect(past).toBeGreaterThanOrEqual(-8);
    expect(Math.abs(await top())).toBeLessThanOrEqual(8);
  });

  // The browser's own stop had two places to stop at, a pixel apart: at the wrong one the film's last text stayed over
  // the configurator.
  test('let go a little above the configurator, the page is in it, not a hair short', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#film')).toHaveClass(/live/);
    await page.waitForTimeout(1500);
    const cdp = await page.context().newCDPSession(page);
    const top = () => page.evaluate(() => Math.round(document.querySelector('.workbench').getBoundingClientRect().top));
    for (const short of [150, 60]) {
      await page.evaluate((short) => {
        document.documentElement.style.scrollBehavior = 'auto';
        document.documentElement.classList.remove('locked');
        scrollTo(0, scrollY + document.querySelector('.workbench').getBoundingClientRect().top - short - 100);
      }, short);
      await page.waitForTimeout(600);
      const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y == null ? [] : [{ x: 195, y }] });
      await touch('touchStart', 500);
      for (let y = 490; y >= 385; y -= 7) { await touch('touchMove', y); await page.waitForTimeout(16); }
      await touch('touchEnd');
      await page.waitForTimeout(1500);
      // (in it, held - or left where the finger let go: never at it with the film still over it)
      const at = await top();
      if (at < 40) await expect(page.locator('html')).toHaveClass(/\blocked\b/);
      else expect(at).toBeGreaterThan(40);
    }
  });

  // The film above the configurator is as tall as the screen: another height (full screen, a keyboard, a browser's bar)
  // put the film back over it, its keys out of reach - a black screen in Safari's engine.
  test('the screen changes its height, and the configurator stays: full screen, a keyboard', async ({ page }) => {
    await page.goto('/#bays=4');
    const there = async () => {
      await expect(page.locator('#film')).toHaveClass(/merged/);
      await expect(page.locator('html')).toHaveClass(/\blocked\b/);
      await expect(page.locator('.workbench')).toHaveCSS('opacity', '1');
    };
    const top = () => page.evaluate(() => Math.abs(document.querySelector('.workbench').getBoundingClientRect().top));
    // (the page is put back in the frame that shows the new size, and the 3D view without a GPU can take a second to
    // let one through: measured sooner, it is a layout nobody sees)
    const home = (when) => expect.poll(top, { message: when, timeout: 10_000 }).toBeLessThanOrEqual(8);
    await there();
    await page.evaluate(() => { Element.prototype.requestFullscreen = () => Promise.resolve(); });   // (the window is resized here)
    for (const by of [80, -240, 0]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height + by });
      await page.waitForTimeout(700);
      await there();
      await home(`${by} px`);
    }
    await page.locator('#viewFull').click();
    await page.setViewportSize({ width: viewport.width, height: viewport.height + 80 });
    await page.waitForTimeout(700);
    await there();
    await page.locator('#viewFull').click();
    await page.setViewportSize(viewport);
    await page.waitForTimeout(700);
    await there();
    await home('back from the full screen');
  });

  // In the configurator, the phone turned on its side and back: the page above it is laid out anew, and the page once
  // came back under it, among the builds, no longer held.
  test('turned on its side and back, the configurator is where it was', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await expect(page.locator('#film')).toHaveClass(/live/);
    await page.locator('.beat.on .cta .btn').first().click();
    await expect(page.locator('#film')).toHaveClass(/merged/);
    await page.waitForTimeout(1500);                         // (the link's scroll and its looks again: main.js)
    await page.evaluate(() => {
      document.documentElement.style.scrollBehavior = 'auto';
      window.scrollBy(0, document.querySelector('.workbench').getBoundingClientRect().top + 1);     // (just past where the stage lets go)
    });
    await expect(page.locator('html')).toHaveClass(/\blocked\b/);
    const top = () => page.evaluate(() => document.querySelector('.workbench').getBoundingClientRect().top);
    await page.setViewportSize({ width: viewport.height, height: viewport.width });
    await page.waitForTimeout(800);
    // (on its side: still in it, where the film lets go - and the page not held where it cannot be used)
    await expect(page.locator('#film')).toHaveClass(/merged/);
    await page.setViewportSize(viewport);
    await expect(page.locator('#film')).toHaveClass(/merged/);
    await expect(page.locator('html')).toHaveClass(/\blocked\b/);
    expect(Math.abs(await top())).toBeLessThanOrEqual(8);
    expect(errors).toEqual([]);
  });
});

// the end of the film: its coda closes the picture into the shape of the configurator, which lies right under it -
// its 3D view where the coda's window is - and takes over there; back up, the film is on top again
test('the film ends inside the configurator', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('#film')).toHaveClass(/live/);
  await page.evaluate(() => {
    const f = document.querySelector('#film'), st = document.querySelector('.film-stage');
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, f.offsetTop + f.offsetHeight - st.offsetHeight - parseFloat(getComputedStyle(st).top) - 4);
  });
  await expect(page.locator('#film')).toHaveClass(/closing/);
  await expect.poll(() => page.locator('.film-stage').evaluate((s) => +s.style.getPropertyValue('--k'))).toBeGreaterThan(0.99);
  await expect(page.locator('.beat.on h2')).toHaveText(/Open source/);
  // the 3D view lies exactly where the coda's window is, at the moment the stage lets go
  // (measured once the page has settled there: a busy machine lays the stage out a frame late - the offsets are in
  // the message when it does not line up)
  await page.evaluate(() => {
    const f = document.querySelector('#film'), st = document.querySelector('.film-stage');
    window.scrollTo(0, f.getBoundingClientRect().top + scrollY + f.offsetHeight - st.offsetHeight - parseFloat(getComputedStyle(st).top) - 1);
  });
  await expect.poll(() => page.evaluate(() => {
    const w = document.querySelector('.film-window').getBoundingClientRect(), v = document.querySelector('.viewer').getBoundingClientRect();
    return [w.left - v.left, w.top - v.top, w.width - v.width, w.height - v.height].map((x) => (Math.abs(x) <= 2 ? 0 : Math.round(x)));
  }), { timeout: 2000 }).toEqual([0, 0, 0, 0]);
  await expect(page.locator('#film')).not.toHaveClass(/merged/);
  await page.locator('.beat.on .cta .btn').click();
  await expect(page.locator('#film')).toHaveClass(/merged/);
  await expect(page.locator('#configurator')).toBeInViewport({ ratio: 0.9 });
  await expect(page.locator('#configurator')).toBeFocused();
  await expect(page.locator('#status')).toHaveClass(/\bok\b/, { timeout: 60_000 });
  // back up into the film: the stage is on top again
  await page.evaluate(() => window.scrollBy(0, -600));   // (a wheel over the 3D view zooms it)
  await expect(page.locator('#film')).not.toHaveClass(/merged/);
  expect(errors).toEqual([]);
});

// The film builds the PC itself (its own frames) and gives way to the configurator: down through it nothing waits on
// the 3D view - no quiet line, the page never held - and back up from the configurator the film is right there.
test('the film builds the PC in its own frames and gives way to the configurator', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('#film')).toHaveClass(/live/);
  const to = (k) => page.evaluate((k) => {
    const f = document.querySelector('#film'), st = f.querySelector('.film-stage');
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, f.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(st).top) + (f.offsetHeight - st.offsetHeight) * k);
  }, k);
  let waited = false;
  for (const k of [0.5, 0.8, 0.88, 0.92, 0.96, 1.01]) {
    await to(k);
    await page.waitForTimeout(150);
    waited ||= await page.evaluate(() => document.querySelector('#film').classList.contains('waiting'));
  }
  expect(waited).toBe(false);
  await expect(page.locator('.film-assemble')).toHaveJSProperty('offsetHeight', 0);
  await expect(page.locator('#film')).toHaveClass(/merged/);
  expect(await page.locator('#film').evaluate((f) => f.classList.contains('live3d'))).toBe(false);
  // (the page stays where it was put: not held back, not pulled elsewhere)
  const y = await page.evaluate(() => scrollY);
  await page.waitForTimeout(1500);
  expect(Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(2);
  await to(0.9);
  await expect(page.locator('#film')).not.toHaveClass(/merged/);
  expect(errors).toEqual([]);
});

// A link to what lies under the configurator scrolls through the film: it was once held at the table and driven into
// the configurator instead, and never came to the builds.
test('a link to the builds goes through the film to them', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('#film')).toHaveClass(/live/);
  await page.locator('.nav a[href="#gallery"]').click();
  const top = () => page.evaluate(() => document.querySelector('#gallery').getBoundingClientRect().top - document.querySelector('.top').offsetHeight);
  await expect.poll(async () => Math.abs(await top()), { timeout: 20_000 }).toBeLessThan(8);
  // (and stays there: the film's stretch goes, the first build's lists come in above it)
  await page.waitForTimeout(2500);
  expect(Math.abs(await top())).toBeLessThan(8);
  expect(errors).toEqual([]);
});

// The wheel that brought the page down through the build goes on a moment after it arrives (a trackpad's glide): the
// page stays square on the configurator - it once went on under the header - and the 3D view is not zoomed away by it.
test('a wheel into the configurator stops at it', async ({ page }) => {
  test.slow();                                              // (each wheel waits on a frame: slow under CI's software GL)
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('#film')).toHaveClass(/live/);
  await page.evaluate(() => {
    const f = document.querySelector('#film'), st = f.querySelector('.film-stage');
    const all = f.offsetHeight - st.offsetHeight, asm = f.querySelector('.film-assemble').offsetHeight;
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, f.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(st).top) + all - asm - 200);
  });
  await page.mouse.move(900, 450);                          // (over where the 3D view will be)
  const merged = () => page.evaluate(() => document.querySelector('#film').classList.contains('merged'));
  for (let i = 0; i < 750 && !(await merged()); i++) { await page.mouse.wheel(0, 80); await page.waitForTimeout(16); }
  expect(await merged()).toBe(true);
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 80); await page.waitForTimeout(16); }
  const off = await page.evaluate(() => {
    const w = document.querySelector('.film-window').getBoundingClientRect(), v = document.querySelector('.viewer').getBoundingClientRect();
    return Math.abs(w.top - v.top);
  });
  expect(off).toBeLessThanOrEqual(2);
  await expect(page.locator('#film')).toHaveClass(/built/);
  // (the view did not move as the build's stretch went)
  expect(await page.evaluate(() => document.querySelector('.viewer').getBoundingClientRect().top - document.querySelector('.top').offsetHeight)).toBeLessThan(40);
  expect(errors).toEqual([]);
});

// the film's build is made ahead (scripts/first-render.mjs) for this very model: the configurator the film gives way to
// shows the PC with no engine at all - and a model changed since is caught here, not by a visitor
test('the configurator after the film shows the PC made ahead, before the engine', async ({ page }) => {
  const errors = watchErrors(page);
  const made = await page.request.get('/scad/first.json');
  expect(made.ok(), 'no build made ahead for this model: run node scripts/first-render.mjs').toBe(true);
  expect((await made.json()).model).toBe(modelSum(fileURLToPath(new URL('../../src', import.meta.url))));
  await page.route('**/openscad/**', (r) => r.abort());
  await page.goto('/');
  await expect(page.locator('#film')).toHaveClass(/live/);
  await page.evaluate(() => {
    const f = document.querySelector('#film'), st = f.querySelector('.film-stage');
    const all = f.offsetHeight - st.offsetHeight, asm = f.querySelector('.film-assemble').offsetHeight;
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, f.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(st).top) + all - asm + 1);
  });
  await expect(page.locator('#film')).toHaveClass(/merged/);
  await rendered(page);
  expect(errors.filter((e) => !/openscad|Failed to load resource|engine/i.test(e))).toEqual([]);
});

// a zoom of the page (or a window made narrower) changes how tall everything in the film is: the place in the film
// is kept, not the scrollY (it once jumped to another moment)
test('the film keeps its place when the window changes size', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#film')).toHaveClass(/live/);
  await page.evaluate(() => {
    const f = document.querySelector('#film'), st = f.querySelector('.film-stage');
    document.documentElement.style.scrollBehavior = 'auto';
    // (the film's own stretch: its length less the coda's, where the stage closes and the PC is built)
    const span = f.offsetHeight - st.offsetHeight - f.querySelector('.film-coda').offsetHeight - f.querySelector('.film-assemble').offsetHeight;
    window.scrollTo(0, f.offsetTop + span * 0.4);
  });
  await expect(page.locator('.beat.on h2')).toHaveText(/One module per slot/);
  const progress = () => page.locator('#filmBar').evaluate((b) => +(b.style.transform.match(/scaleX\(([\d.]+)\)/)?.[1] ?? 0));
  // (the picture glides after the scroll: the place is read once it has settled)
  let seen = -1;
  await expect.poll(async () => { const p = await progress(), still = p > 0.3 && p === seen; seen = p; return still; }, { intervals: [400] }).toBe(true);
  const before = seen;
  await page.setViewportSize({ width: 1000, height: 560 });    // (as a zoom does: the svh of the film change too)
  await expect.poll(async () => Math.abs((await progress()) - before)).toBeLessThan(0.02);
  await expect(page.locator('.beat.on h2')).toHaveText(/One module per slot/);
});

// the blueprint and the explode: on, off, and nothing breaks
test('the blueprint draws the build with its sizes, the explode takes it apart and back', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#bays=4');
  await rendered(page);
  const bp = page.getByRole('button', { name: /^Blueprint/ });
  await bp.click();
  await expect(bp).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vx-title')).toContainText(/4/);
  await bp.click();
  await expect(bp).toHaveAttribute('aria-pressed', 'false');
  const ex = page.getByRole('button', { name: /^Take the build apart/ });
  await ex.click();
  await expect(ex).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vx-range')).toHaveValue('100');
  await ex.click();
  await expect(ex).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.vx-range')).toHaveValue('0');
  expect(errors).toEqual([]);
});

// "Share": the link, and a picture of the build made for it, ready to save
test('the share dialog makes a picture of the build', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#bays=4');
  await rendered(page);
  await page.locator('#share').click();
  const dialog = page.locator('dialog.sf-share');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.sf-url')).toHaveValue(/bays=4|\/s\//);
  await expect(dialog.locator('.sf-img')).toBeVisible({ timeout: 15_000 });
  expect(await dialog.locator('.sf-img').evaluate((im) => im.naturalWidth)).toBeGreaterThan(600);
  await expect(dialog.locator('.sf-save')).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a share page sends you to its build', async ({ page }) => {
  await page.goto('/m/router/');
  await page.waitForURL(/#.*rack_modules=/);
  await expect(page.locator('#steps')).toContainText('JetKVM');
});

test('two patch panels keep their own ports, and the piece view keeps the piece', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#bays=4&rack_modules=patch,patch,label');
  await rendered(page);
  const trays = page.locator('#steps .tray-ports');
  await expect(trays).toHaveCount(2);
  await trays.nth(1).locator('summary').click();
  await trays.nth(1).locator('.port-name').first().fill('My NAS');
  await trays.nth(1).locator('.port-name').first().press('Tab');
  await expect(page).toHaveURL(/rack_modules=patch,patch:rj45m=My_NAS/);
  // the label module says its own text
  const text = page.locator('#steps .rows .label-text');
  await text.fill('Rack two');
  await text.press('Tab');
  await expect(page).toHaveURL(/label:Rack_two/);
  // piece by piece: the second patch panel stays chosen (it fell back to the switch once)
  await page.getByRole('button', { name: 'Piece by piece' }).click();
  const pick = page.locator('select.piece-select');
  const second = await pick.locator('option', { hasText: 'Patch panel 2' }).getAttribute('value');
  await pick.selectOption(second);
  await rendered(page);
  await expect(pick.locator('option:checked')).toHaveText(/Patch panel 2/);
  await expect(page).toHaveURL(/module_type=patch:rj45m=My_NAS/);
  expect(errors).toEqual([]);
});

test('undo and redo', async ({ page }) => {
  await page.goto('/#bays=4');
  await rendered(page);
  await page.locator('.seg-btn', { hasText: /^5$/ }).first().click();
  await expect(page).toHaveURL(/bays=5/);
  await page.locator('#undo').click();
  await expect(page).not.toHaveURL(/bays=5/);
  await page.locator('#redo').click();
  await expect(page).toHaveURL(/bays=5/);
});

// Every build the engine renders comes with the PC around it. The case is made a part at a time (a step that yields,
// scene.js), and the whole scene made at once skipped it: the PC was there only in the build made ahead - the film's
// and the first look's - and gone at the first edit, the printed parts alone in the 3D view.
test('a build rendered again keeps the PC around it', async ({ page }) => {
  // (three.js tells its devtools of each scene it makes: the 3D view's is looked into through that)
  await page.addInitScript(() => {
    window.__scenes = [];
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => { if (e.detail?.isScene) window.__scenes.push(e.detail); });
  });
  const pc = () => page.evaluate(() => {
    const room = window.__scenes.map((s) => s.getObjectByName('scene')).find(Boolean);
    let meshes = 0;
    room?.getObjectByName('case')?.traverse((o) => { if (o.isMesh) meshes++; });
    return { room: room?.uuid ?? null, meshes };
  });
  await page.goto('/#bays=4');
  await rendered(page);
  await expect.poll(async () => (await pc()).meshes).toBeGreaterThan(50);
  const first = (await pc()).room;
  await page.locator('.seg-btn', { hasText: /^5$/ }).first().click();
  await expect(page).toHaveURL(/bays=5/);
  await expect.poll(async () => (await pc()).room).not.toBe(first);
  await rendered(page);
  expect((await pc()).meshes).toBeGreaterThan(50);
});

test('a short link opens the same build', async ({ page, context }) => {
  await page.goto('/#bays=5&rack_modules=uswflex,ms105g,ux,patch&ks_names=WAN,LAN,NAS&label_text=MY%20LAB');
  await rendered(page);
  await page.locator('#share').click();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  const other = await context.newPage();
  await other.goto(url);
  await expect(other).toHaveURL(/ks_names=WAN,LAN,NAS/);
  await expect(other).toHaveURL(/rack_modules=uswflex,ms105g,ux,patch/);
});

test('the 3D view turns with the keyboard and says what it shows', async ({ page }) => {
  await page.goto('/#bays=4');
  await rendered(page);
  const canvas = page.locator('#view canvas');
  await expect(canvas).toHaveAttribute('aria-label', /3D view.*4 bays/);
  await canvas.focus();
  await canvas.press('ArrowLeft');
  await canvas.press('+');
});

test('the kit downloads with every piece', async ({ page }) => {
  test.setTimeout(480_000);
  await page.goto('/#bays=4');
  await rendered(page);
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 420_000 }), page.locator('#kitBar').click()]);
  expect(download.suggestedFilename()).toMatch(/^bay2rack-kit-4bay\.zip$/);
  // (the file all there before the test ends: a context closed with a download still coming takes the browser down,
  // and the next test with it)
  expect(await download.path()).toBeTruthy();
  await expect(page.locator('#status')).toHaveText(/Kit ready: \d+ files/);
});

test('the button panel can go without LEDs', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#bays=4&rack_modules=uswflex,buttons');
  await rendered(page);
  const step = page.locator('#steps [data-key="buttons"]');
  await expect(step).toContainText('LED style');
  await step.locator('label.toggle', { hasText: 'Power and disk LEDs' }).click();
  await expect(page).toHaveURL(/btn_led=false/);
  // no LEDs: nothing about them left to choose
  await expect(step).not.toContainText('LED style');
  await expect(step).toContainText('no LED holes');
  await rendered(page);
  expect(errors).toEqual([]);
});

test('perforated covers for the floppy bays go in the view, the pieces and the kit', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#bays=4');
  await rendered(page);
  const bar = page.locator('#kitBar');
  const pieces = async () => Number((await bar.textContent()).match(/\d+/)[0]);
  const before = await pieces();
  const step = page.locator('#steps [data-key="floppy"]');
  await step.locator('summary').click();
  await step.locator('.seg-btn', { hasText: /^2$/ }).click();
  await expect(page).toHaveURL(/floppy_covers=2/);
  await expect(step.locator('summary')).toContainText('2 covers');
  // (no vented panel in this build: the covers' pattern is chosen here)
  await expect(step.locator('.seg-btn', { hasText: 'Honeycomb' })).toBeVisible();
  await expect.poll(pieces).toBe(before + 2);
  await rendered(page);
  // the piece view has it, laid out to print
  await page.getByRole('button', { name: 'Piece by piece' }).click();
  const pick = page.locator('select.piece-select');
  const cover = await pick.locator('option', { hasText: 'Floppy bay cover' }).getAttribute('value');
  await pick.selectOption(cover);
  await rendered(page);
  await expect(pick.locator('option:checked')).toHaveText(/Floppy bay cover × 2/);
  expect(errors).toEqual([]);
});
