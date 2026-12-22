import { expect } from '@playwright/test';

// the last render is shown
export const rendered = (page) => expect(page.locator('#status')).toHaveText(/Done in|Hecho en/);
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
