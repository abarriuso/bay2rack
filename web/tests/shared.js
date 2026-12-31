import { expect } from '@playwright/test';

// The last render is shown: the engine is done and the 3D view has taken the film's place. (A click before that is
// tried again until the view is there, and each new try scrolls the page a little: out of the editor, on a slow machine.)
export const rendered = async (page) => {
  await expect(page.locator('#status')).toHaveText(/Done in|Hecho en/);
  await expect(stage(page)).toHaveClass(/\blive\b/);
};
// errors in the console
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}
// to a place of the film (0..1), or past it: 1 more is the way the panel comes up
export const toFilm = (page, k) => page.evaluate((k) => {
  const reel = document.querySelector('#reel').offsetHeight, panel = document.querySelector('#configurator');
  const way = panel.getBoundingClientRect().top + scrollY - reel - parseFloat(getComputedStyle(panel).scrollMarginTop) - document.querySelector('.top').offsetHeight;
  scrollTo({ top: k <= 1 ? reel * k : reel + way * (k - 1), behavior: 'instant' });
}, k);
export const stage = (page) => page.locator('#stage');
// back to where the editor is in place, wherever the panel's own clicks left the page: the view's keys work only there
export const toEditor = async (page) => {
  await toFilm(page, 2);
  await expect(page.locator('html')).toHaveClass(/\bworking\b/);
};
