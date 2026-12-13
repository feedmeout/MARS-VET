/**
 * The camera demo's report (owner's phone test, 11 December 2026: the report
 * button led back to the demo page, where the role is chosen, and the owner
 * wanted the report).
 *
 * There is one demo, and it follows the class rule (owner, 12 December 2026).
 * A station opened from camera-demo.html runs as a station of the student
 * view: the visitor is the fourth member of Team Demo, holding the role
 * chosen on the demo page, beside three simulated teammates. With its clues
 * logged, the report button opens the student app's writing page, with the
 * findings logged at the station. The Recorder writes the report; a visitor
 * in any other role watches the read-only form fill in as the simulated
 * Recorder writes it, sees it sent, with the 30 seconds in which the team may
 * undo it, and goes on. The report sent, the tab is back on the demo page,
 * which says so; a station opened there again holds the role chosen then.
 * Nothing reaches the study's backend, and every key stays in the camera
 * demo's own storage.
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
// Not on the fake: demo tabs with the real SDK left to load, so that nothing
// reaching the backend (BACKEND) is a finding.
const BACKEND = /firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebaseinstallations\.googleapis\.com|firebaseappcheck\.googleapis\.com|firebaseio\.com/;

/** The station opened from the demo page in `role`, every clue it shows logged. */
async function logStation(page, base, role) {
    await page.goto(base + '/camera-demo.html?station=' + KEY);
    await page.locator('#cd-one .roles a', { hasText: role }).click();
    await page.waitForURL(new RegExp('scene-viewer\\.html\\?scenario=hvac-refrigeration-01&location=0&role=' + role.toLowerCase()));
    await page.waitForFunction(() => { const s = window.CameraAR && window.CameraAR.state(); return !!(s && (s.locked || s.fallback)); }, null, { timeout: 30000 });
    await page.waitForFunction(() => [...document.querySelectorAll('.arov-hotspot')].some((h) => h.offsetParent), null, { timeout: 30000 });
    // Every ring in: the overlay has settled.
    await page.waitForFunction(() => window.AROverlay && window.AROverlay._state.settled, null, { timeout: 30000 });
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
    expect(rings.length, `the ${role} sees clues`).toBeGreaterThan(0);
    for (const ring of rings) {
        const spot = page.locator('.arov-hotspot:visible').filter({ has: page.locator('.dot', { hasText: new RegExp('^' + ring + '$') }) }).first();
        await spot.click();
        // The clue open on the card, its question shown.
        await expect(spot).toHaveClass(/\bis-pinned\b/);
        await expect.poll(answers, { message: `clue ${ring} has its verdicts` }).not.toBeNull();
        const a = await answers();
        await press('#fd-opts .fd-opt', a.ok);
        if (a.right.length) {
            await expect(page.locator('#fd-build .fd-word').first()).toBeVisible();
            await press('#fd-build .fd-word', a.right);
        }
        // The finding logged: the ring shows it.
        await expect(spot).toHaveClass(/\bis-logged\b/);
    }
    await expect(page.locator('#fd-report')).toHaveClass(/\bready\b/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('marsvet-team') || '{}').role), 'the station holds the role chosen')
        .toBe(role.toLowerCase());
}

/** The report button: the student app's writing page, with the findings, in Team Demo. */
async function openReport(page, role) {
    await page.locator('#fd-report-btn').click();
    await page.waitForURL(new RegExp('index\\.html\\?resume=ar&scenario=hvac-refrigeration-01&location=0&lang=en&role=' + role + '&writing=1'), { timeout: 20000 });
    await expect(page.locator('#writing-screen')).toHaveClass(/\bactive\b/, { timeout: 20000 });
    await expect(page.locator('#consent-screen')).not.toBeVisible();
    await expect(page.locator('#writing-screen', { hasText: 'Observations you logged in the scene' })).toBeVisible();
    // The teammates' lines above the form, one each as they tell (the
    // simulated teammates tell about 15, 30 and 45 s after the station opens).
    await expect(page.locator('#writing-demo-shared .wd-tell').first()).toBeVisible({ timeout: 20000 });
    return page.evaluate(() => {
        const team = JSON.parse(localStorage.getItem('marsvet-team') || '{}');
        return {
            guest: localStorage.getItem('marsvet_guest_mode'),
            team: [team.teamName, team.teamId, team.role, team.roleWeek],
            prefix: window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.prefix,
            writer: window.app._isDesignatedWriter(),
        };
    });
}

/** Back on the demo page with the note; then nothing of the demo outside its storage. */
async function backOnTheDemoPage(page, context, base, backend, errors) {
    await page.waitForURL(new RegExp('/camera-demo\\.html\\?station=' + KEY + '$'), { timeout: 20000 });
    await expect(page.locator('#cd-note')).toHaveText('Report sent. In class, the team goes on to the next station.');
    await expect(page.locator('#cd-one .roles a')).toHaveCount(4);
    expect(backend, 'nothing went to the study\'s backend').toEqual([]);
    expect(errors).toEqual([]);
    // A tab of the student app beside it, not a demo tab, holds none of it.
    const other = await context.newPage();
    await other.goto(base + '/offline.html');
    expect(await other.evaluate(() => ['marsvet-team', 'marsvet_research_consent', 'marsvet_guest_mode', 'marsvet-student-id']
        .map((k) => localStorage.getItem(k)))).toEqual([null, null, null, null]);
    await other.close();
}

test('as the Critic, the visitor watches the simulated Recorder write the report and send it', async ({ page, baseURL, context }) => {
    test.setTimeout(240000);
    const base = baseURL || '';
    const backend = [];
    context.on('request', (r) => { if (BACKEND.test(r.url())) backend.push(r.url()); });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await logStation(page, base, 'Critic');
    expect(await openReport(page, 'critic'), 'the fourth member of Team Demo, the Critic, who watches').toEqual({
        guest: null, team: ['Team Demo', 'T001', 'critic', 6], prefix: 'demo-cam:', writer: false,
    });
    await expect(page.locator('#writing-role-gate')).toHaveText('The Recorder is writing. Tell them what you found.');
    await expect(page.locator('#writing-demo-shared .wd-tells-lead')).toHaveText('What your teammates told you');
    const blanks = page.locator('#structured-response input.template-field');
    expect(await blanks.count()).toBeGreaterThan(5);
    expect(await blanks.evaluateAll((els) => els.every((e) => e.readOnly || e.disabled)), 'the form is read-only').toBe(true);

    // The form fills in, a blank at a time.
    const filled = () => blanks.evaluateAll((els) => els.filter((e) => e.value.trim()).length);
    await expect.poll(filled, { timeout: 20000 }).toBeGreaterThanOrEqual(2);
    const early = await filled();
    await expect.poll(filled, { timeout: 30000 }).toBeGreaterThan(early);
    // Sent: the team may undo it for 30 seconds, then goes on.
    await expect(page.locator('#submit-btn')).toContainText('Submitted', { timeout: 60000 });
    await expect(page.locator('#submit-btn')).toBeDisabled();
    await expect(page.locator('#writing-screen', { hasText: 'Recorder submitted' })).toBeVisible();
    const values = await blanks.evaluateAll((els) => els.map((e) => e.value));
    expect(values[0], 'the date').toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}$/);
    expect(values[1], 'the team').toBe('Team Demo');
    await expect(page.locator('#submit-btn')).toHaveText(/Continue/, { timeout: 45000 });
    await expect(page.locator('#submit-btn')).toBeEnabled();
    expect(await page.evaluate(() => {
        const s = window.MARSVET_DEMO_DB.read();
        const p = s.pendingSubmissions['T001__hvac-refrigeration-01__loc0'];
        return p && [p.status, p.submittedByRole, p.demoSimulated];
    }), 'the simulated Recorder\'s report, final').toEqual(['final', 'recorder', true]);

    await page.locator('#submit-btn').click();
    await backOnTheDemoPage(page, context, base, backend, errors);

    // The next station, as the Navigator: the role chosen now.
    await page.locator('#cd-one .roles a', { hasText: 'Navigator' }).click();
    await page.waitForURL(/scene-viewer\.html\?scenario=hvac-refrigeration-01&location=0&role=navigator/);
    await page.waitForFunction(() => !!window.AROverlay, null, { timeout: 30000 });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('marsvet-team') || '{}').role)).toBe('navigator');
});

test('as the Critic, the visitor goes on before the Recorder has sent: the Recorder finishes and sends it then', async ({ page, baseURL, context }) => {
    test.setTimeout(180000);
    const base = baseURL || '';
    const backend = [];
    context.on('request', (r) => { if (BACKEND.test(r.url())) backend.push(r.url()); });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await logStation(page, base, 'Critic');
    await openReport(page, 'critic');
    const blanks = page.locator('#structured-response input.template-field');
    await expect.poll(() => blanks.evaluateAll((els) => els.filter((e) => e.value.trim()).length), { timeout: 20000 })
        .toBeGreaterThanOrEqual(1);
    const total = await blanks.count();
    expect(await page.evaluate(() => window.MARSVET_DEMO_DB.read().pendingSubmissions['T001__hvac-refrigeration-01__loc0']),
        'not sent yet').toBeUndefined();
    // Continue at once: before 13 December 2026 the report stayed unsent.
    await expect(page.locator('#submit-btn')).toBeEnabled();
    await page.locator('#submit-btn').click();
    // The note "Report sent" says it went (backOnTheDemoPage).
    await backOnTheDemoPage(page, context, base, backend, errors);
    // The demo page loads no demo database: its store is read as it lies in
    // the camera demo's own storage (js/demo-storage.js 'demo-cam:',
    // js/demo-mode.js '__fakefs').
    const report = await page.evaluate(() => {
        const s = JSON.parse(Storage.prototype.getItem.call(window.localStorage, 'demo-cam:__fakefs') || '{}');
        const id = 'T001__hvac-refrigeration-01__loc0';
        const p = (s.pendingSubmissions || {})[id], d = (s.teamDrafts || {})[id];
        return { sent: p ? [p.submittedByRole, p.demoSimulated] : null, draft: d ? [d.submitted, d.fields.length, d.fields.filter(Boolean).length] : null };
    });
    expect(report.sent, 'the simulated Recorder sent it').toEqual(['recorder', true]);
    expect(report.draft[0]).toBe(true);
    expect(report.draft[1]).toBe(total);
    expect(report.draft[2], 'more than the blank written while the visitor watched').toBeGreaterThan(2);
});

test('as the Recorder, the visitor writes the report and sends it', async ({ page, baseURL, context }) => {
    test.setTimeout(180000);
    const base = baseURL || '';
    const backend = [];
    context.on('request', (r) => { if (BACKEND.test(r.url())) backend.push(r.url()); });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await logStation(page, base, 'Recorder');
    expect(await openReport(page, 'recorder'), 'the fourth member of Team Demo, the Recorder, who writes').toEqual({
        guest: null, team: ['Team Demo', 'T001', 'recorder', 6], prefix: 'demo-cam:', writer: true,
    });
    await expect(page.locator('#writing-role-gate')).toHaveCount(0);
    await expect(page.locator('#writing-demo-shared .wd-tells-lead')).toHaveText('Demo: you write for the team.');

    const blanks = page.locator('#writing-screen input[type="text"], #writing-screen textarea');
    const n = await blanks.count();
    for (let i = 0; i < n; i++) { const b = blanks.nth(i); if (await b.isVisible() && await b.isEditable()) await b.fill('ok ' + i); }
    await page.locator('#submit-btn').click();
    await page.getByRole('button', { name: 'Submit response', exact: true }).click();
    await page.getByRole('button', { name: 'Continue →', exact: true }).click({ timeout: 20000 });
    await backOnTheDemoPage(page, context, base, backend, errors);
});
