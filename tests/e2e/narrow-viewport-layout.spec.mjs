/**
 * Layout findings, asserted the only way layout can be: measured.
 *
 * Both were found and fixed against a real browser at a real width, so the
 * tests live here rather than as string-matching over CSS. A rule can be
 * present and still not do what it claims; only the box tells the truth.
 *
 * ── The hub scrolled sideways on a phone ─────────────────────────────
 *
 * Two flex items refused to shrink below a fixed floor:
 *   #mc-detail   min-width: 320px
 *   .hub-aside   flex: 0 0 360px  (0 = never shrink)
 *
 * At 360px the document was 415px wide, so the right edge of every panel sat
 * off-screen and the whole hub had to be scrolled horizontally to be read.
 *
 * ── The writing header clipped the EN/ΕΛ toggle ──────────────────────
 *
 * `.header` reserves `padding-right: 64px` to clear the language toggle when
 * it floats fixed at the viewport's top-right. The writing screen MOUNTS that
 * toggle inside its own `.lang-toggle-slot` — so the reservation was holding
 * space for a control that was already inside the header, squeezing the real
 * content into a narrower box. The toggle ended up 12px past the header's own
 * right edge (357 vs 345) with the timer mounted and the longer Greek back
 * label.
 *
 * Run against a local static server:
 *   cd ar-app && python3 -m http.server 5050
 *   cd tests && BASE_URL=http://127.0.0.1:5050 npx playwright test e2e/narrow-viewport-layout
 */
import { test, expect, settled } from '../fixtures.mjs';
import { chromium } from '@playwright/test';

/** The demo hub drawn in full: its classes listed, the page at rest. */
async function hubDrawn(page) {
    await expect(page.locator('.mc-class-btn').first()).toBeVisible({ timeout: 20_000 });
    await settled(page);
}

/** A context at one viewport, past both entry gates. */
async function at(baseURL, width) {
    const browser = await chromium.launch();
    const context = await browser.newContext({ baseURL, viewport: { width, height: 780 } });
    await context.addInitScript(() => {
        try {
            // Both gates: the teacher hub's and the student app's.
            sessionStorage.setItem('marsvet-teacher-entered', '1');
            sessionStorage.setItem('marsvet-entered', '1');
            // A demo tab, not the fake: firebase-config.js puts the demo's own backend (js/demo-mode.js) in place.
            sessionStorage.setItem('marsvet-demo-mode', '1');
            localStorage.setItem('marsvet-disable-gate', '1');
            localStorage.setItem('marsvet_research_consent', JSON.stringify({
                dataCollection: true, timestamp: new Date().toISOString(), version: '1.0',
            }));
            localStorage.setItem('mars-vet:tour-seen-v1', '1');
        } catch (e) { /* storage unavailable */ }
    });
    return { browser, context };
}

const PHONE_WIDTHS = [360, 390];

for (const width of PHONE_WIDTHS) {
    test(`the hub does not scroll sideways at ${width}px`, async ({ baseURL }) => {
        test.setTimeout(90_000);
        const { browser, context } = await at(baseURL, width);
        try {
            const page = await context.newPage();
            await page.goto('/hub.html', { waitUntil: 'domcontentloaded' });
            await hubDrawn(page);
            const over = await page.evaluate(() => {
                const de = document.documentElement;
                return de.scrollWidth - de.clientWidth;
            });
            expect(over, `hub overflows by ${over}px at ${width}`).toBe(0);
        } finally {
            await browser.close();
        }
    });
}

test('and the desktop two-column layout is untouched', async ({ baseURL }) => {
    // The fix must not "solve" the overflow by collapsing the layout for
    // everyone. The aside keeps its cap and the detail keeps its width.
    test.setTimeout(90_000);
    const { browser, context } = await at(baseURL, 1280);
    try {
        const page = await context.newPage();
        await page.goto('/hub.html', { waitUntil: 'domcontentloaded' });
        await hubDrawn(page);
        const r = await page.evaluate(() => {
            const w = (sel) => {
                const el = document.querySelector(sel);
                return el ? Math.round(el.getBoundingClientRect().width) : null;
            };
            const de = document.documentElement;
            const aside = document.querySelector('.hub-aside');
            return { over: de.scrollWidth - de.clientWidth, aside: w('.hub-aside'), detail: w('#mc-detail'),
                hidden: !!(aside && aside.hidden), cap: aside ? aside.style.maxWidth : null };
        });
        expect(r.over).toBe(0);
        // The "Needs attention" rail shows only while a
        // lesson runs (hub-layout.spec.mjs has it beside a running lesson).
        // With none, the main column has the room; the rail keeps its cap.
        expect(r.hidden).toBe(true);
        expect(r.aside).toBe(0);
        expect(r.cap).toBe('380px');               // still capped
        expect(r.detail).toBeGreaterThan(700);     // the main column takes the room
    } finally {
        await browser.close();
    }
});

for (const width of PHONE_WIDTHS) {
    test(`the writing header does not clip the language toggle at ${width}px`, async ({ baseURL }) => {
        test.setTimeout(90_000);
        const { browser, context } = await at(baseURL, width);
        try {
            const page = await context.newPage();
            await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
            // The app up, its toggle mounted, the page drawn in its own fonts.
            await page.waitForFunction(() => !!(window.app && document.getElementById('language-toggle-btn')), null, { timeout: 20_000 });
            await settled(page);
            const r = await page.evaluate(() => {
                // The demo tab passes its own consent form (js/demo-mode.js)
                // and the first-run tour starts on Team Setup. The tour hides
                // the floating toggle while it runs; a visitor ends it with
                // "Skip tour", and so does this check.
                if (window.MarsTour) window.MarsTour.skip();
                const scr = document.getElementById('writing-screen');
                document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
                scr.classList.add('active');
                const hdr = scr.querySelector('.header');
                const slot = scr.querySelector('.lang-toggle-slot');
                const tslot = scr.querySelector('.session-timer-slot');
                const btn = document.getElementById('language-toggle-btn');
                // Mount the toggle where the screen mounts it.
                if (btn && slot) slot.appendChild(btn);
                // The worst case is the full header: timer present, and the
                // Greek back label, which is longer than the English.
                const tc = document.createElement('div');
                tc.className = 'session-timer-container';
                tc.innerHTML = '<span>44:59</span>';
                tc.style.cssText = 'padding:6px 12px;background:#eee;border-radius:8px;white-space:nowrap;';
                if (tslot) tslot.appendChild(tc);
                const back = scr.querySelector('.back-btn span[data-i18n]');
                if (back) back.textContent = 'Πίσω στην Τοποθεσία';

                const hb = hdr.getBoundingClientRect();
                const bb = btn.getBoundingClientRect();
                return {
                    spillsHeader: bb.right > hb.right + 1,
                    clippedByViewport: bb.right > document.documentElement.clientWidth,
                    headerOverflows: hdr.scrollWidth > hdr.clientWidth,
                    visible: bb.width > 0 && bb.height > 0,
                };
            });
            expect(r.visible, 'the toggle must still be rendered').toBe(true);
            expect(r.spillsHeader, 'the toggle escaped its own header').toBe(false);
            expect(r.clippedByViewport, 'the toggle is off-screen').toBe(false);
            expect(r.headerOverflows, 'the header row overflows its box').toBe(false);
        } finally {
            await browser.close();
        }
    });
}
