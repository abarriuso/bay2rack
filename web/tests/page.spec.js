// The page in a browser: its words, the Spanish page, the film, the way from the film to the 3D view, phones.
// Most of these guard something that broke once.
import { test, expect, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { modelSum } from '../scripts/scad-sum.mjs';
import { rendered, watchErrors, toFilm, stage } from './shared.js';

const html = (page) => page.locator('html');
const caption = (page) => page.locator('.beats > li.on');

test('the page has its words before any script, and the files search engines read', async ({ page, request }) => {
  const source = await (await request.get('/')).text();
  expect(source).toContain('A mini rack in the drive bays of your old PC');
  expect(source).toContain('hreflang="es"');
  expect(source).toContain('"@type": "SoftwareApplication"');
  expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap:');
  expect(await (await request.get('/sitemap.xml')).text()).toContain('/es/');
  expect((await request.get('/manifest.webmanifest')).ok()).toBeTruthy();
  expect((await request.get('/sw.js')).ok()).toBeTruthy();
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('A mini rack in the drive bays of your old PC');
  expect(errors).toEqual([]);
});

test('/es/ is Spanish, its scripts and pictures load from one folder up', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/es/');
  await expect(html(page)).toHaveAttribute('lang', 'es');
  await expect(page.locator('h1')).toHaveText(/Un mini rack/);
  await expect(page.locator('#steps .step h3').first()).toHaveText('Partir de');
  expect(errors).toEqual([]);
});

// the root sends a Spanish browser to /es/ without loading again: the pictures of the builds, still to come, were
// looked for under /es/ then
test.describe('in a Spanish browser', () => {
  test.use({ locale: 'es-ES' });
  test('the pictures of the builds load from the root too', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/es\/$/);
    await page.locator('#gallery').scrollIntoViewIfNeeded();
    const first = page.locator('.gallery img').first();
    await first.scrollIntoViewIfNeeded();
    await expect.poll(() => first.evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
  });
});

test('no text is missing: no key of the texts shows in the editor', async ({ page }) => {
  await page.goto('/#bays=4&rack_modules=ms105g,kvm:jet+nano,patch&case_model=quiet_full&scene=homelab');
  await rendered(page);
  for (const tab of ['case', 'inside', 'make', 'look', 'out']) {
    await page.locator(`#tab-${tab}`).click();
    const text = await page.locator('#panelBody').evaluate((b) => [...b.querySelectorAll(':not(.form *, .log)')]
      .flatMap((e) => [...e.childNodes].filter((n) => n.nodeType === 3 && e.checkVisibility()).map((n) => n.data)).join('\n'));
    expect(text.match(/\b[a-z]+[A-Za-z]*_\w+/g) ?? [], tab).toEqual([]);
  }
});

test('the film follows the scroll: each text comes in at its place', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(caption(page).locator('h1')).toBeVisible();
  await toFilm(page, 0.4);
  await expect(caption(page).locator('h2')).toHaveText('One module per slot');
  await expect(page.locator('#film')).toHaveClass(/on/);
  expect(errors).toEqual([]);
});

// The first scroll sets the film going, through to the editor; a second one hands the page back.
test('the first scroll plays the film; another stops it, and it does not start again', async ({ page }) => {
  const y = () => page.evaluate(() => scrollY);
  await page.goto('/');
  await expect(page.locator('#steps .step').first()).toBeAttached();
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, 100);
  await expect.poll(y).toBeGreaterThan(400);               // (with no more scrolling than that)
  await page.waitForTimeout(400);
  await page.mouse.wheel(0, 100);
  await page.waitForTimeout(600);
  const held = await y();
  await page.waitForTimeout(1200);
  expect(Math.abs(await y() - held)).toBeLessThan(2);
  await page.mouse.wheel(0, 100);
  await page.waitForTimeout(1200);
  expect(await y() - held).toBeLessThan(200);
});

test('the film played through ends at the editor', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('#steps .step').first()).toBeAttached();
  await page.keyboard.press('ArrowDown');
  await expect(html(page)).toHaveClass(/working/);
  await expect(stage(page)).toHaveClass(/live/);
  await expect.poll(() => page.evaluate(() => Math.abs(document.querySelector('.panel-head').getBoundingClientRect().top - document.querySelector('.top').offsetHeight))).toBeLessThan(2);
  expect(errors).toEqual([]);
});

// The full pictures (1600 px, the whole of them 21 MB) are asked for around the place only, and the engine (11 MB) and
// the 3D view not at all: a visitor who only looks at the first picture gets a light page that does not shift, with the
// picture of their own theme, asked for once.
test('a page nobody scrolls stays light, does not shift, and shows its own theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const asked = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname + new URL(r.url()).search));
  await page.addInitScript(() => {
    window.shift = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.shift += e.value; })
      .observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('/');
  await expect(page.locator('#steps .step').first()).toBeAttached();
  await page.waitForTimeout(5000);
  expect(asked.filter((u) => /openscad|viewer-|scene-/.test(u))).toEqual([]);
  expect(asked.filter((u) => /\/scroll\/\w+\/1600\//.test(u)).length).toBeLessThan(60);
  expect(await page.evaluate(() => window.shift)).toBeLessThan(0.02);
  expect(await page.locator('#still').evaluate((i) => i.currentSrc)).toMatch(/\/scroll\/light\/\w+\/0001\.webp\?v=\w+$/);
  expect(asked.filter((u) => /\/scroll\/dark\//.test(u))).toEqual([]);
  expect(new Set(asked.filter((u) => /\/0001\.webp/.test(u))).size).toBeLessThanOrEqual(2);   // (the still, and the film's small one)
  // into the film: the full pictures round the place, and under the film's version (kept long, new after an encode)
  await toFilm(page, 0.4);
  const full = () => asked.filter((u) => /\/scroll\/\w+\/1600\//.test(u));
  await expect.poll(() => full().length).toBeGreaterThan(8);
  expect(full().length).toBeLessThan(120);
  expect(full()[0]).toMatch(/\.webp\?v=\w+$/);
});

// The 3D view takes over from the film's last picture where that one is: the same camera, so nothing jumps. The case's
// edges in the two pictures are compared, not the colours.
test('the 3D view takes over from the film in the very same place', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });         // (the towers against black)
  const errors = watchErrors(page);
  await page.goto('/');
  await toFilm(page, 1);
  await expect(stage(page)).toHaveClass(/live/);
  await page.waitForTimeout(1500);
  const centre = async () => {
    const png = (await page.screenshot({ clip: { x: 0, y: 60, width: 1280, height: 780 } })).toString('base64');
    return page.evaluate(async (png) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
      g.drawImage(img, 0, 0);
      // the towers are far lighter than the wall in the upper part of the picture: where they begin and end there
      const row = g.getImageData(0, 260, img.width, 1).data, light = [];
      for (let x = 0; x < img.width; x++) if (row[4 * x] > 150) light.push(x);
      const col = g.getImageData(780, 0, 1, 300).data;
      let top = 0;
      while (top < 300 && col[4 * top] < 150) top++;
      return { left: light[0], right: light.at(-1), top };
    }, png);
  };
  const model = await centre();
  await page.addStyleTag({ content: '.stage .viewer { opacity: 0 !important; transition: none !important; }' });
  await page.waitForTimeout(300);
  const film = await centre();
  expect(film.top).toBeGreaterThan(0);
  for (const k of ['left', 'right', 'top']) expect(Math.abs(model[k] - film[k]), `${k}: ${JSON.stringify({ model, film })}`).toBeLessThanOrEqual(8);
  expect(errors).toEqual([]);
});

test('down into the editor and back up: the panel beside the view, then the film again', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await toFilm(page, 2);
  await expect(html(page)).toHaveClass(/working/);
  await expect(stage(page)).toHaveClass(/live/);
  const [panel, bar] = [await page.locator('#configurator').boundingBox(), await page.locator('.floatbar').boundingBox()];
  expect(bar.x + bar.width).toBeLessThan(panel.x);
  // (the page stays where it was put: not held back, not pulled elsewhere)
  const y = await page.evaluate(() => scrollY);
  await page.waitForTimeout(1000);
  expect(Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(2);
  await toFilm(page, 0.9);
  await expect(stage(page)).not.toHaveClass(/live/);
  await expect(caption(page).locator('h2')).toBeVisible();
  expect(errors).toEqual([]);
});

// the 3D view is not there yet (a slow connection): the film's last picture stays until it is
test('a 3D view that comes late takes over when it comes', async ({ page }) => {
  let go;
  const held = new Promise((ok) => { go = ok; });
  await page.route('**/viewer-*.js', async (r) => { await held; await r.continue(); });
  await page.goto('/');
  await toFilm(page, 2);
  await expect(html(page)).toHaveClass(/working/);
  await expect(page.locator('#film')).toHaveClass(/on/);
  await expect(stage(page)).not.toHaveClass(/live/);
  go();
  await expect(stage(page)).toHaveClass(/live/);
});

// The film's build is made ahead (scripts/first-render.mjs) for this very model: the 3D view shows it with no engine at
// all, and a model changed since is caught here, not by a visitor.
test('the PC made ahead shows before the engine', async ({ page }) => {
  const errors = watchErrors(page);
  const made = await page.request.get('/scad/first.json');
  expect(made.ok(), 'no build made ahead for this model: run node scripts/first-render.mjs').toBe(true);
  expect((await made.json()).model).toBe(modelSum(fileURLToPath(new URL('../../src', import.meta.url))));
  await page.route('**/openscad/**', (r) => r.abort());
  await page.goto('/');
  await toFilm(page, 2);
  await expect(stage(page)).toHaveClass(/live/);
  expect(errors.filter((e) => !/openscad|Failed to load resource|engine/i.test(e))).toEqual([]);
});

test('a link to the builds goes past the film to them, and stays there', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.locator('.top a[href="#gallery"]').click();
  const top = () => page.evaluate(() => Math.abs(document.querySelector('#gallery').getBoundingClientRect().top - document.querySelector('.top').offsetHeight));
  await expect.poll(top, { timeout: 20_000 }).toBeLessThan(8);
  await page.waitForTimeout(2000);
  expect(await top()).toBeLessThan(8);
  expect(errors).toEqual([]);
});

test('a build of the gallery opens in the editor', async ({ page }) => {
  await page.goto('/');
  await page.locator('.gallery a').nth(1).click();
  await expect(page).toHaveURL(/#.*rack_modules=/);
  await expect(page.locator('.panel-head')).toBeInViewport();
});

// a zoom of the page (or a narrower window) changes how tall everything is: the place in the film is kept
test('the film keeps its place when the window changes size', async ({ page }) => {
  await page.goto('/');
  await toFilm(page, 0.4);
  await expect(caption(page).locator('h2')).toHaveText('One module per slot');
  const at = () => page.evaluate(() => scrollY / document.querySelector('#reel').offsetHeight);
  await page.setViewportSize({ width: 1000, height: 560 });
  await expect.poll(async () => Math.abs(await at() - 0.4)).toBeLessThan(0.01);
  await expect(caption(page).locator('h2')).toHaveText('One module per slot');
});

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('there is no film: its first picture and text, and the editor under it', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('#reel')).toBeHidden();
    await page.locator('.beats .btn').click();
    await expect(stage(page)).toHaveClass(/live/);
    await expect(page.locator('.panel-head')).toBeInViewport();
  });
});

// A phone: an iPhone's screen and touch (in Chromium: Safari itself only on a real one).
test.describe('on a phone', () => {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices['iPhone 14'];
  test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });

  test('nothing is wider than the screen, the text and its button show', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await expect(page.locator('h1')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.beats .btn')).toBeInViewport({ ratio: 1 });
    await toFilm(page, 2);
    await expect(html(page)).toHaveClass(/docked/);
    for (const width of [320, 375, 390, 430]) {
      await page.setViewportSize({ width, height: viewport.height });
      for (const tab of ['case', 'inside', 'make', 'look', 'out']) {
        await page.locator(`#tab-${tab}`).click();
        await page.evaluate(() => Promise.all(document.querySelector('#panelBody').getAnimations().map((a) => a.finished)));
        const wide = await page.evaluate(() => [...document.querySelectorAll('body *')]
          .filter((e) => e.checkVisibility() && !e.closest('.gallery, .stage, .log, .sr-only, .skip') && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
          .map((e) => e.className || e.tagName));
        expect(wide, `${width} px, ${tab}`).toEqual([]);
        expect(await page.evaluate(() => innerWidth), `${width} px, ${tab}`).toBe(width);
      }
    }
    expect(errors).toEqual([]);
  });

  test('the 3D view stays over the panel while its steps scroll', async ({ page }) => {
    await page.goto('/');
    await toFilm(page, 2);
    await expect(stage(page)).toHaveClass(/live/);
    await page.locator('#tab-inside').click();
    await page.evaluate(() => scrollBy(0, 300));
    const [view, head] = [await page.locator('.viewer').boundingBox(), await page.locator('.panel-head').boundingBox()];
    expect(Math.abs(view.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(view.y + view.height - head.y)).toBeLessThanOrEqual(2);
  });

  test('turned on its side and back, the editor is where it was', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await toFilm(page, 2);
    await expect(html(page)).toHaveClass(/docked/);
    const top = () => page.evaluate(() => document.querySelector('#configurator').getBoundingClientRect().top);
    const was = await top();
    await page.setViewportSize({ width: viewport.height, height: viewport.width });
    await expect(html(page)).toHaveClass(/working/);
    await page.waitForTimeout(500);
    await page.setViewportSize(viewport);
    await expect(html(page)).toHaveClass(/docked/);
    await expect.poll(async () => Math.abs(await top() - was)).toBeLessThanOrEqual(8);
    expect(errors).toEqual([]);
  });
});
