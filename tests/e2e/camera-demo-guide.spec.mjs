/**
 * The camera AR demo as a first-time visitor meets it, and the way back from
 * a station opened there.
 *
 * What was wrong: a partner on a
 * video call opened the Camera AR demo, opened Station 1 as the Recorder and
 * pressed "← Back": the student app opened on its research consent form
 * (p1-partner, shots 059-060). The page itself was a research control panel:
 * five research settings first, then 30 stations with four role buttons each,
 * no steps, nothing saying the camera mode needs a phone, and on a phone the
 * last setting ran off the screen (p6-37).
 *
 * Now: in a camera-demo tab Back leads back to the view of the demo page the
 * station was opened from, and index.html sends such a tab back there too,
 * save for the report button's report (owner's phone test, 11 December 2026:
 * the button led back to the demo page, and the owner wanted the report;
 * tests/e2e/camera-demo-report.spec.mjs writes one and sends it); the page
 * leads with three steps and one station, every
 * station folds under "All stations", the research settings under "Advanced
 * options", both closed, and the settings still reach the stations.
 *
 * No fake camera is needed: without one the station opens in the screen view.
 * tests/unit/camera-demo-way-back.test.mjs runs the same exits in a vm.
 */
import { test, expect } from '../fixtures.mjs';

const FEATURED = 'hvac-refrigeration-01_walk_in_cooler';
const ROW = 'tourism-03_tourism_03_loc2';

// Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
test.describe('camera demo: the page and the way back', () => {
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one desktop run; the phone width is set where it matters');
    });

    test('an address with a station that does not exist says so, over the list of the stations there are', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 780 });
        for (const [asked, said] of [
            ['station=hvac-refrigeration-09_nowhere', 'This station does not exist. Choose one of the stations below.'],
            ['card=nowhere&lang=el', 'Αυτός ο σταθμός δεν υπάρχει. Διάλεξε έναν από τους παρακάτω.'],
        ]) {
            await page.goto('/camera-demo.html?' + asked);
            await expect(page.locator('#cd-note')).toHaveText(said);
            await expect(page.locator('#cd-note')).toBeInViewport();
            await expect(page.locator('#cd-all')).toHaveJSProperty('open', true);
            await expect(page.locator('.st')).toHaveCount(30);
            await expect(page.locator('.st').first()).toBeInViewport();
        }
        await page.goto('/camera-demo.html?lang=en');
        await expect(page.locator('#cd-feat')).toBeVisible();
        await expect(page.locator('#cd-note')).toBeEmpty();
    });

    test('"← Back" from a station opened from the camera demo returns to the demo page, never to the consent form', async ({ page }) => {
        test.setTimeout(90000);
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto('/camera-demo.html');
        await expect(page.locator('#cd-feat')).toBeVisible();

        // The station the page leads with, opened here, then Back.
        await page.locator('#cd-open-here').click();
        await page.waitForURL(/\/scene-viewer\.html\?scenario=hvac-refrigeration-01&location=0&role=critic&/);
        await page.locator('#back-btn').click();
        await page.waitForURL(/\/camera-demo\.html#cd-feat$/);
        await expect(page.locator('#consent-screen')).toHaveCount(0);
        await expect(page.locator('#cd-feat')).toBeVisible();

        // A station from "All stations": Back lands on its row, the list open.
        await page.locator('#cd-all > summary').click();
        const row = page.locator('#st-' + ROW);
        await row.locator('.roles a', { hasText: 'Recorder' }).click();
        await page.waitForURL(/\/scene-viewer\.html\?scenario=tourism-03&location=1&role=recorder&/);
        await page.locator('#back-btn').click();
        await page.waitForURL(new RegExp('/camera-demo\\.html#st-' + ROW + '$'));
        await expect(page.locator('#cd-all')).toHaveJSProperty('open', true);
        await expect(row).toBeInViewport();

        // The report button (it shows once every clue is logged) opens the
        // report as a student's opens: the student app's writing page, for the
        // station and the role, with no consent form.
        await row.locator('.roles a', { hasText: 'Navigator' }).click();
        await page.waitForURL(/\/scene-viewer\.html\?scenario=tourism-03&location=1&role=navigator&/);
        await page.waitForFunction(() => typeof window.goToReport === 'function');
        await page.evaluate(() => window.goToReport());
        await page.waitForURL(/\/index\.html\?resume=ar&scenario=tourism-03&location=1&lang=en&role=navigator&writing=1$/);
        await expect(page.locator('#writing-screen')).toHaveClass(/\bactive\b/, { timeout: 20000 });
        await expect(page.locator('#consent-screen')).toBeHidden();

        // The student app, reached any other way in the tab: the demo page, no consent form.
        await page.goto('/index.html');
        await page.waitForURL(/\/camera-demo\.html$/);
        await expect(page.locator('#cd-how')).toBeVisible();

        // Where a card's QR code leads (mostly on a phone): Back lands there again.
        await page.goto('/camera-demo.html?station=' + FEATURED);
        await page.locator('.st .roles a', { hasText: 'Narrator' }).click();
        await page.waitForURL(/\/scene-viewer\.html\?scenario=hvac-refrigeration-01&location=0&role=narrator&/);
        await page.locator('#back-btn').click();
        await page.waitForURL(new RegExp('/camera-demo\\.html\\?station=' + FEATURED + '$'));
        await expect(page.locator('.st')).toHaveCount(1);
        expect(errors).toEqual([]);
    });

    test('the page leads with three steps and one station; the folds start closed and the settings still reach the stations', async ({ page }) => {
        await page.goto('/camera-demo.html');
        await expect(page.locator('.steps li')).toHaveCount(3);
        await expect(page.locator('#cd-feat .feat-kicker')).toHaveText('HVAC & Refrigeration · Week 1 · Station 1');
        await expect(page.locator('#cd-feat a', { hasText: 'Show card' })).toHaveAttribute('href', new RegExp('/camera-demo\\.html\\?card=' + FEATURED + '$'));
        await expect(page.locator('#cd-open-here')).toHaveAttribute('href',
            'scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=critic&lang=en&condition=AR_ASYMMETRIC');
        await expect(page.locator('#cd-feat .chips a')).toHaveText(['Navigator', 'Narrator', 'Recorder']);
        for (const fold of ['#cd-all', '#cd-adv']) await expect(page.locator(fold)).toHaveJSProperty('open', false);
        await expect(page.locator('.st')).toHaveCount(30);
        await expect(page.locator('#cd-all-n')).toHaveText('(15 scenarios, 30 stations)');
        for (const id of ['#cd-arm', '#cd-steady', '#cd-lively', '#cd-depth', '#cd-reset']) await expect(page.locator(id)).toBeHidden();

        // The research team's settings: open the fold, change two of them.
        await page.locator('#cd-adv > summary').click();
        await Promise.all([page.waitForEvent('load'), page.locator('#cd-steady').selectOption('off')]);
        await expect(page.locator('#cd-adv'), 'the fold stays open after the reload').toHaveJSProperty('open', true);
        await expect(page.locator('#cd-adv-n')).toHaveText('· 1 setting changed');
        await expect(page.locator('#cd-open-here')).toHaveAttribute('href', /&condition=AR_ASYMMETRIC&steady=off$/);
        await Promise.all([page.waitForEvent('load'), page.locator('#cd-arm').selectOption('AR_SYMMETRIC')]);
        await expect(page.locator('#cd-adv-n')).toHaveText('· 2 settings changed');
        await expect(page.locator('#cd-open-here')).toHaveAttribute('href', /&condition=AR_SYMMETRIC&steady=off$/);
        await expect(page.locator('#st-' + ROW + ' .roles a').first()).toHaveAttribute('href', /&condition=AR_SYMMETRIC&steady=off$/);
        await expect(page.locator('#cd-feat .feat-roles')).toContainText('every role sees every clue');

        // "Start again" empties the demo's own keys and nothing else.
        await page.evaluate(() => { localStorage.setItem('demo-cam:probe', '1'); localStorage.setItem('probe-outside', '1'); });
        await page.locator('#cd-reset').click();
        await expect(page.locator('#cd-reset-note')).toHaveText('The demo starts again from the beginning.');
        expect(await page.evaluate(() => [localStorage.getItem('demo-cam:probe'), localStorage.getItem('probe-outside')])).toEqual([null, '1']);
        await page.evaluate(() => localStorage.removeItem('probe-outside'));
    });

    test('on a computer the page says the camera mode needs a phone, and what the computer shows instead', async ({ page }) => {
        await page.goto('/camera-demo.html');
        await expect(page.locator('#cd-device')).toHaveText('The camera mode needs a phone. On a computer, “Open here” shows the station '
            + 'as a picture on the screen instead, with the same clues to tap; if the computer has a webcam, the station asks for it first.');
        await expect(page.locator('#cd-device')).toBeInViewport();

        // On a phone (a coarse pointer, which the browser's touch emulation
        // does not report), "Open here" is the camera.
        await page.addInitScript(() => {
            const real = window.matchMedia.bind(window);
            window.matchMedia = (q) => (q === '(pointer: coarse)' ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : real(q));
        });
        await page.reload();
        await expect(page.locator('#cd-device')).toHaveText('On a phone, “Open here” starts the camera: point it at the card, shown on another screen or printed.');
    });

    test('at 390 px nothing is cut off and every control is at least 44 px tall', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const views = [
            ['/camera-demo.html', '.st', 30],
            ['/camera-demo.html?station=' + FEATURED, '.st', 1],
            ['/camera-demo.html?card=' + FEATURED, '.card canvas', 1],
        ];
        for (const [path, ready, n] of views) {
            await page.goto(path);
            await expect(page.locator(ready)).toHaveCount(n);
            await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
            const bad = await page.evaluate(() => {
                const out = [];
                const W = document.documentElement.clientWidth;
                if (document.documentElement.scrollWidth > W) out.push('the page scrolls sideways: ' + document.documentElement.scrollWidth);
                const name = (e) => e.id || e.textContent.trim().replace(/\s+/g, ' ').slice(0, 40);
                // A select's options, measured in its own font: the text must fit beside the arrow.
                const fits = (s, text) => {
                    const cs = getComputedStyle(s);
                    const span = document.createElement('span');
                    span.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:' + cs.font;
                    span.textContent = text;
                    document.body.appendChild(span);
                    const w = span.getBoundingClientRect().width;
                    span.remove();
                    return w <= s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 20;
                };
                for (const e of document.querySelectorAll('a[href], button, select, summary')) {
                    const r = e.getBoundingClientRect();
                    if (!r.width || !r.height) continue;
                    if (r.left < -0.5 || r.right > W + 0.5) out.push(`cut off: ${name(e)} (${Math.round(r.left)} to ${Math.round(r.right)})`);
                    if (r.height < 43.5) out.push(`under 44 px: ${name(e)} (${Math.round(r.height)})`);
                    if (e.tagName === 'SELECT') for (const o of e.options) if (!fits(e, o.text)) out.push(`option cut: ${e.id}: ${o.text}`);
                }
                return out;
            });
            expect(bad, path).toEqual([]);
        }
    });

    test('a station opened in a new tab (Ctrl+click) is still in the camera demo, never the real app', async ({ page, context }) => {
        await page.goto('/camera-demo.html');
        await expect(page.locator('#cd-feat .chips a')).toHaveCount(3);
        const [tab] = await Promise.all([
            context.waitForEvent('page'),
            page.locator('#cd-feat .chips a', { hasText: 'Navigator' }).click({ modifiers: ['ControlOrMeta'] }),
        ]);
        await tab.waitForLoadState('domcontentloaded');
        await tab.waitForFunction(() => !!window.CameraARConfig);
        expect(await tab.evaluate(() => ({
            demo: window.CameraARConfig.cameraDemo(),
            prefix: window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.prefix,
            back: sessionStorage.getItem('camera-demo-return'),
        }))).toEqual({ demo: true, prefix: 'demo-cam:', back: 'camera-demo.html#cd-feat' });
        await expect(page).toHaveURL(/\/camera-demo\.html$/);
        await tab.close();
    });
});
