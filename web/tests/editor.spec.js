// The editor in a browser, with real OpenSCAD renders: its views, the share dialog, short links, undo and the kit.
// Each one guards something that broke once.
import { test, expect } from '@playwright/test';
import { rendered, watchErrors, toEditor } from './shared.js';

const seg = (page, name) => page.locator('#steps .seg-btn', { hasText: name });
const byPiece = async (page) => {
  await toEditor(page);
  await page.getByRole('button', { name: 'By piece' }).click();
};
const tab = (page, key) => page.locator(`#tab-${key}`).click();

// the blueprint and the explode: on, off, and nothing breaks
test('the blueprint draws the build with its sizes, the explode takes it apart and back', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#bays=4');
  await rendered(page);
  const bp = page.getByRole('button', { name: 'Drawing with measurements' });
  await bp.click();
  await expect(bp).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vx-title')).toContainText(/4/);
  await bp.click();
  await expect(bp).toHaveAttribute('aria-pressed', 'false');
  const ex = page.getByRole('button', { name: 'Take it apart' });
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
  await expect(dialog.getByText('Save the picture')).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a share page sends you to its build', async ({ page }) => {
  await page.goto('/m/router/');
  await page.waitForURL(/#.*rack_modules=/);
  await tab(page, 'inside');
  await expect(page.locator('#steps')).toContainText('JetKVM');
});

test('two patch panels keep their own ports, and the piece view keeps the piece', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#bays=4&rack_modules=patch,patch,label');
  await rendered(page);
  await tab(page, 'inside');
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
  await byPiece(page);
  const pick = page.locator('.view-bar select');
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
  await seg(page, /^5$/).first().click();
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
  await seg(page, /^5$/).first().click();
  await expect(page).toHaveURL(/bays=5/);
  await expect.poll(async () => (await pc()).room).not.toBe(first);
  await rendered(page);
  expect((await pc()).meshes).toBeGreaterThan(50);
});

test('a short link opens the same build', async ({ page, context }) => {
  await page.goto('/#bays=5&rack_modules=uswflex,ms105g,ux,patch&ks_names=WAN,LAN,NAS&label_text=MY%20LAB');
  await rendered(page);
  await page.locator('#share').click();
  await expect(page.locator('dialog.sf-share')).toBeVisible();   // (it opens once the link is copied)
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
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 420_000 }), page.locator('#kit').click()]);
  expect(download.suggestedFilename()).toMatch(/^bay2rack-kit-4bay\.zip$/);
  // (the file all there before the test ends: a context closed with a download still coming takes the browser down,
  // and the next test with it)
  expect(await download.path()).toBeTruthy();
  await expect(page.locator('#status')).toHaveText(/Kit downloaded: \d+ files/);
});

test('the button panel can go without LEDs', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#bays=4&rack_modules=uswflex,buttons');
  await rendered(page);
  await tab(page, 'inside');
  const step = page.locator('#steps [data-key="buttons"]');
  await expect(step).toContainText('LED style');
  await step.locator('label.toggle', { hasText: 'Power and disk LEDs' }).click();
  await expect(page).toHaveURL(/btn_led=false/);
  // no LEDs: nothing about them left to choose
  await expect(step).not.toContainText('LED style');
  await expect(step).toContainText('no holes for LEDs');
  await rendered(page);
  expect(errors).toEqual([]);
});

test('perforated covers for the floppy bays go in the view, the pieces and the kit', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#bays=4');
  await rendered(page);
  const bar = page.locator('#pieceCount');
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
  await byPiece(page);
  const pick = page.locator('.view-bar select');
  const cover = await pick.locator('option', { hasText: 'Floppy bay cover' }).getAttribute('value');
  await pick.selectOption(cover);
  await rendered(page);
  await expect(pick.locator('option:checked')).toHaveText(/Floppy bay cover × 2/);
  expect(errors).toEqual([]);
});
