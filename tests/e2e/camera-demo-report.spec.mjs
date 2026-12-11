/**
 * The camera demo's report (owner's phone test, 11 December 2026: the report
 * button led back to the demo page, where the role is chosen, and the owner
 * wanted the report).
 *
 * A station opened from camera-demo.html, its clues logged, the report button
 * opens the report as a student's opens: the student app's writing page, with
 * the findings logged at the station, the visitor writing as a guest holding
 * the station's role. Sent, the report brings the tab back to the demo page,
 * which says so. Nothing reaches the study's backend, and the guest keys stay
 * in the camera demo's own storage.
 *
 * No camera here: the station falls back to its picture, which carries the
 * same clues.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'one browser is enough for the flow');
});
test.use({ viewport: { width: 393, height: 696 } });

const KEY = 'hvac-refrigeration-01_walk_in_cooler';

test('the camera demo\'s report opens with the findings, and once sent the tab is back on the demo page', async ({ page, baseURL, context }) => {
    test.setTimeout(150000);
    const base = baseURL || '';
    const backend = [];
    context.on('request', (r) => {
        if (/firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebaseinstallations\.googleapis\.com|firebaseappcheck\.googleapis\.com|firebaseio\.com/.test(r.url())) backend.push(r.url());
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(base + '/camera-demo.html?station=' + KEY);
    await page.locator('#cd-one .roles a', { hasText: 'Critic' }).click();
    await page.waitForURL(/scene-viewer\.html\?scenario=hvac-refrigeration-01&location=0&role=critic/);
    await page.waitForFunction(() => { const s = window.CameraAR && window.CameraAR.state(); return !!(s && (s.locked || s.fallback)); }, null, { timeout: 30000 });
    await page.waitForFunction(() => [...document.querySelectorAll('.arov-hotspot')].some((h) => h.offsetParent), null, { timeout: 30000 });
    await page.waitForTimeout(800);

    // Log every clue the Critic sees, with the right verdict and words.
    const answers = () => page.evaluate(() => {
        const q = (document.getElementById('fd-q') || {}).textContent || '';
        for (const sid in window.AR_SCENES) for (const lk in window.AR_SCENES[sid]) {
            const vis = window.AR_SCENES[sid][lk].visuals || {};
            for (const id in vis) {
                const j = vis[id].judge;
                if (!j || !j.q || (q !== j.q.en && q !== j.q.el)) continue;
                const word = (w) => (typeof w === 'string' ? w : w.en);
                const opts = (vis[id].note && vis[id].note.options) || [];
                return { ok: j.opts.filter((o) => o.ok).map((o) => o.label.en), right: opts.filter((o) => o.ok).map((o) => word(o.word)) };
            }
        }
        return null;
    });
    const press = async (sel, labels) => {
        const all = page.locator(sel);
        const n = await all.count();
        for (let i = 0; i < n; i++) if (labels.includes((await all.nth(i).textContent()).trim())) { await all.nth(i).click(); return; }
    };
    const rings = [...new Set(await page.locator('.arov-hotspot:visible .dot').allTextContents())].sort();
    expect(rings.length, 'the Critic sees clues').toBeGreaterThan(0);
    for (const ring of rings) {
        await page.locator('.arov-hotspot:visible').filter({ has: page.locator('.dot', { hasText: new RegExp('^' + ring + '$') }) }).first().click();
        await page.waitForTimeout(300);
        const a = await answers();
        expect(a, `clue ${ring} has its verdicts`).not.toBeNull();
        await press('#fd-opts .fd-opt', a.ok);
        await page.waitForTimeout(200);
        await press('#fd-build .fd-word', a.right);
        await page.waitForTimeout(300);
    }
    await expect(page.locator('#fd-report')).toHaveClass(/\bready\b/);

    // The report: the student app's writing page, not the demo page.
    await page.locator('#fd-report-btn').click();
    await page.waitForURL(/index\.html\?resume=ar&scenario=hvac-refrigeration-01&location=0&lang=en&role=critic&writing=1/, { timeout: 20000 });
    await expect(page.locator('#writing-screen')).toHaveClass(/\bactive\b/, { timeout: 20000 });
    const logged = page.locator('#writing-screen', { hasText: 'Observations you logged in the scene' });
    await expect(logged).toBeVisible();
    expect(await page.evaluate(() => ({
        guest: localStorage.getItem('marsvet_guest_mode'),
        team: JSON.parse(localStorage.getItem('marsvet-team') || '{}'),
        prefix: window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.prefix,
        writer: window.app._isDesignatedWriter(),
    })), 'a guest on their own, holding the role, who writes the report').toEqual({
        guest: 'true', team: { role: 'critic' }, prefix: 'demo-cam:', writer: true,
    });

    // Write it and send it.
    const blanks = page.locator('#writing-screen input[type="text"], #writing-screen textarea');
    const n = await blanks.count();
    for (let i = 0; i < n; i++) { const b = blanks.nth(i); if (await b.isVisible() && await b.isEditable()) await b.fill('ok ' + i); }
    await page.locator('#submit-btn').click();
    await page.getByRole('button', { name: 'Submit response', exact: true }).click();
    await page.getByRole('button', { name: 'Continue →', exact: true }).click({ timeout: 20000 });

    // Back on the demo page the station was opened from, which says so.
    await page.waitForURL(new RegExp('/camera-demo\\.html\\?station=' + KEY + '$'), { timeout: 20000 });
    await expect(page.locator('#cd-note')).toHaveText('Report sent. In class, the team goes on to the next station.');
    await expect(page.locator('#cd-one .roles a')).toHaveCount(4);

    expect(backend, 'nothing went to the study\'s backend').toEqual([]);
    expect(errors).toEqual([]);

    // The guest keys stayed in the camera demo's storage: a tab of the
    // student app beside it, not a demo tab, is no guest.
    const other = await context.newPage();
    await other.goto(base + '/offline.html');
    expect(await other.evaluate(() => [localStorage.getItem('marsvet_guest_mode'), localStorage.getItem('marsvet-team')])).toEqual([null, null]);
});
