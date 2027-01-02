/**
 * Station cards (hub, QR section): the printed cards the camera AR mode tracks.
 *
 * With the camera switch on (for the test tab, on the local server), the QR
 * section for AR conditions gains "Station cards": one A4 sheet per station,
 * with the station's target art at least 18 cm wide, the station number and
 * scenario name in small type in the margin outside the art, no QR code (in
 * class the student app opens each station; the camera demo's sheets carry
 * one, tests/e2e/camera-demo.spec.mjs) and the teacher footer "Print on
 * matte paper. Do not laminate." With the switch off the section is exactly
 * as it was. The printed set of the classes on paper is a different generator
 * (tests/e2e/print-set.spec.mjs).
 *
 * Uses the fake-Firebase fixture so hub.html's auth gate passes.
 */
import { test, expect, cameraSwitchOff } from '../fixtures.mjs';
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');
const MM = 96 / 25.4;   // CSS px per mm

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'a desktop teacher surface, in its own browser');
});

async function hub(baseURL, { switchOn }) {
    const browser = await chromium.launch();
    // switchOn false: the hub with the camera switch off (it ships on), the shipped config served with that line set to false.
    const context = await browser.newContext({ viewport: { width: 1380, height: 1000 } });
    await context.route('**/firebase-config.js', (route) => route.fulfill({ contentType: 'application/javascript', body: FAKE_FIREBASE }));
    await context.route('**/vendor/firebase/**', (route) => route.fulfill({
        contentType: 'application/javascript', body: '/* stubbed by station-cards.spec */',
    }));
    if (switchOn) await context.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = true; });
    else await cameraSwitchOff(context);
    // The print window prints on load; record it instead of opening a dialog.
    await context.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
    const page = await context.newPage();
    await page.goto((baseURL || '') + '/hub.html', { waitUntil: 'load' });
    await page.evaluate(() => {
        window.gotoTab('content-library');
        window.clSwitchSubtab('instructional-materials');
        window.switchMaterialsTab('qr-section', null);
    });
    return { browser, context, page };
}

test('station cards: one A4 sheet per station, art ≥ 18 cm, labels beside the art, no QR code, footer', async ({ baseURL }) => {
    const { browser, context, page } = await hub(baseURL, { switchOn: true });
    try {
        const box = page.locator('#qr-section #station-cards');
        await expect(box).toBeVisible();
        await expect(box.locator('#station-cards-btn')).toHaveText('Station cards');
        // The class QR the section already had is still there, unchanged.
        await expect(page.locator('#qr-section button[data-on-click="generateQRs()"]')).toBeVisible();

        await page.selectOption('#station-cards-scenario', 'hvac-refrigeration-01');
        const [popup] = await Promise.all([context.waitForEvent('page'), page.click('#station-cards-btn')]);

        const sheets = page.locator('#station-cards-output .sc-sheet');
        await expect(sheets).toHaveCount(2);
        const name = await page.evaluate(() => {
            for (const s of Object.values(window.SCENARIOS_DATA)) {
                const hit = s.scenarios.find((x) => x.id === 'hvac-refrigeration-01');
                if (hit) return hit.name.en;
            }
            return null;
        });
        for (const n of [1, 2]) {
            const sheet = page.locator(`#station-cards-output .sc-sheet[data-station="${n}"]`);
            await expect(sheet.locator('.sc-station')).toHaveText(`Station ${n}`);
            await expect(sheet.locator('.sc-scenario')).toHaveText(name);
            await expect(sheet.locator('.sc-footer')).toHaveText('Print on matte paper. Do not laminate.');
            await expect(sheet.locator('.sc-art')).toHaveAttribute('src', /images\/scenes\/hvac-refrigeration-01_[a-z_]+_target\.svg$/);
            await expect.poll(() => sheet.locator('.sc-art').evaluate((i) => i.complete && i.naturalWidth), { timeout: 10000 })
                .toBeGreaterThan(0);
            await expect(sheet.locator('.sc-qr'), 'a class card has no QR code').toHaveCount(0);
            const geo = await sheet.evaluate((s) => {
                const a = s.querySelector('.sc-art').getBoundingClientRect(), m = s.querySelector('.sc-station').getBoundingClientRect();
                const overlap = Math.min(a.right, m.right) - Math.max(a.left, m.left) > 0 && Math.min(a.bottom, m.bottom) - Math.max(a.top, m.top) > 0;
                return { artWidth: a.width, artHeight: a.height, overlap, labelLeftOfArtRight: m.left - a.right };
            });
            expect(geo.artWidth, 'the art is at least 18 cm wide').toBeGreaterThanOrEqual(180 * MM - 1);
            expect(geo.artHeight / geo.artWidth).toBeCloseTo(2 / 3, 2);
            expect(geo.overlap, 'the station number is in the margin, not on the art').toBe(false);
            expect(geo.labelLeftOfArtRight).toBeGreaterThan(0);
        }

        // The print window: the same sheets, A4 landscape, and it prints.
        await popup.waitForFunction(() => window.__printed === 1, null, { timeout: 15000 });
        await expect(popup.locator('.sc-sheet')).toHaveCount(2);
        expect(await popup.evaluate(() => document.querySelector('style').textContent)).toContain('@page{size:A4 landscape');
        // The art resolves against the hub (<base>); no QR code.
        expect(await popup.evaluate(() => [...document.querySelectorAll('.sc-art')].map((i) => i.src)))
            .toEqual([1, 2].map(() => expect.stringMatching(/^http:\/\/[^/]+\/images\/scenes\/hvac-refrigeration-01_[a-z_]+_target\.svg$/)));
        await expect(popup.locator('.sc-qr')).toHaveCount(0);
        expect(await popup.title()).toBe('MARS-VET Station Cards');
    } finally { await browser.close(); }
});

// Printed from the browser's own menu (Ctrl+P), the pane gave five sides for the
// QR card and two stations: the hub's tabs over the QR card, a station card that
// broke over two pages with its scenario's name cut off, and a last page with an
// empty frame; the QR card alone had a second page with a drop-down list on it.
// Fails against the unmodified tree: 2 sides for the QR card alone.
test('the browser\'s own print command: the QR card on one page, each station card whole on a page of its own', async ({ baseURL }) => {
    const { browser, context, page } = await hub(baseURL, { switchOn: true });
    const pages = async () => ((await page.pdf({ preferCSSPageSize: true })).toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    try {
        // The live site names its version in the page's last line; a local copy has none.
        await page.evaluate(() => { const label = document.getElementById('build-badge'); label.textContent = 'MARS-VET v1.0'; label.style.display = ''; });
        await expect(page.locator('#build-badge')).toBeVisible();
        await page.click('#qr-section button[data-on-click="generateQRs()"]');
        await expect(page.locator('#qr-output .qr-card canvas')).toBeVisible();
        expect(await pages(), 'the QR card alone').toBe(1);

        await page.selectOption('#station-cards-scenario', 'hvac-refrigeration-01');
        const [popup] = await Promise.all([context.waitForEvent('page'), page.click('#station-cards-btn')]);
        await popup.waitForFunction(() => window.__printed === 1, null, { timeout: 15000 });
        await popup.close();
        await expect(page.locator('#station-cards-output .sc-sheet')).toHaveCount(2);
        expect(await pages(), 'the QR card and two station cards').toBe(3);

        // On the paper: 277 mm by 190 mm inside the margins, nothing wider, and only the cards.
        await page.emulateMedia({ media: 'print' });
        await page.setViewportSize({ width: Math.floor(277 * MM), height: Math.floor(190 * MM) });
        const seen = await page.evaluate(() => ({
            sheets: [...document.querySelectorAll('#station-cards-output .sc-sheet')].map((s) => {
                const r = s.getBoundingClientRect();
                return [r.left, r.width, ...[...s.children].map((c) => c.getBoundingClientRect().right)].map(Math.round);
            }),
            others: ['.cl-subtabs', '#station-cards-scenario', '#station-cards-btn', '#print-lang-select', '#build-badge']
                .filter((q) => document.querySelector(q).getClientRects().length),
        }));
        for (const [left, width, ...rights] of seen.sheets) {
            expect(left).toBe(0);
            expect(width).toBe(Math.round(277 * MM));
            expect(Math.max(...rights), 'no part of a card leaves the paper').toBeLessThanOrEqual(width);
        }
        expect(seen.others, 'no tab, list or button on the paper, nor the version label under the last card').toEqual([]);
    } finally { await browser.close(); }
});

test('station cards: switched off, the QR section is as it was', async ({ baseURL }) => {
    const { browser, page } = await hub(baseURL, { switchOn: false });
    try {
        await expect(page.locator('#qr-section button[data-on-click="generateQRs()"]')).toBeVisible();
        await expect(page.locator('#station-cards')).toHaveCount(0);
        await expect(page.locator('#qr-section')).not.toContainText('Station cards');
    } finally { await browser.close(); }
});
