/**
 * The walkthrough of the teachers' evaluation session, driven in the page:
 * demo.html?walkthrough=teacher-evaluation, then the hub in the demonstration
 * environment (ar-app/js/demo-walkthrough.js), on the real demo stand-in, not
 * on the e2e fake.
 *
 * The specs check what a presenter relies on in front of examiners:
 *
 *   - the hub opens as the teachers found it: the Demo class (Tourism) in
 *     week 4 with its session running, four teams, a quiet attention rail and
 *     the guide's first step;
 *   - a real session in the same browser keeps every key it had, and the demo
 *     writes only under its own namespace;
 *   - "Make a team need attention" raises Team C's two cards and nobody
 *     else's, "Send hint" reaches Team C only, and "Let Team C carry on"
 *     clears the rail;
 *   - "Show the report" opens Team A's finished report on the Grading tab;
 *   - "Start again" brings the hub back as the teachers found it.
 *
 * The documents and the simulated class are compared with the evaluation's own
 * scripts in tests/unit/demo-walkthrough.test.mjs.
 */
import { test, expect } from '../fixtures.mjs';

test.skip(({ isMobile }) => isMobile, 'the walkthrough is shown on a computer');

// The demonstration needs no third-party script: the stand-in replaces the
// Firebase SDK, and the hub has its own copy of the icon set.
test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net)\/|\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

async function startWalkthrough(page) {
    await page.goto('/demo.html?walkthrough=teacher-evaluation');
    await expect(page.locator('#walk')).toContainText('The teachers’ evaluation session');
    await page.click('#walk-start');
    await page.waitForURL(/\/hub\.html$/);
    await expect(page.locator('#mw-guide')).toContainText('step 1 of 10');
}

async function openDemoClass(page, tab) {
    await page.locator('.mc-class-btn', { hasText: 'Demo class (Tourism)' }).click();
    await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText('Demo class (Tourism)');
    await expect(page.locator('#mc-detail-title .mc-week-badge')).toHaveAttribute('aria-label', 'Week 4');
    if (tab) await page.locator('#mc-class-tabs [role="tab"]', { hasText: tab }).click();
}

async function goToStep(page, label) {
    for (let i = 0; i < 12; i++) {
        if ((await page.locator('#mw-guide .mw-count').innerText()).startsWith(label + ' ')) return;
        await page.click('#mw-guide [aria-label="Next step"]');
    }
    throw new Error(`no step ${label}`);
}

const demoStore = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('__fakefs') || '{}'));

// Every key outside the demos' namespaces, read through the real store.
const realKeysAll = () => JSON.stringify(Object.keys(localStorage).filter((k) => !k.startsWith('demo-')).sort()
    .map((k) => [k, localStorage.getItem(k)]));

// Every key outside the demo's namespace, read through the real store.
const realKeys = () => JSON.stringify(Object.keys(localStorage).filter((k) => !k.startsWith('demo-walk:')).sort()
    .map((k) => [k, localStorage.getItem(k)]));

test('the start page sends the presenter to the exit where it is, in the bar at the top', async ({ page }) => {
    // The note said "at the bottom left", where the old DEMO pill sat; the
    // exit has since moved into the DEMO bar at the top of every page, and
    // the bottom of the screen holds the guide, which has no exit.
    await page.goto('/demo.html?walkthrough=teacher-evaluation');
    await expect(page.locator('#walk-note')).toContainText('in the bar at the top');
    await page.click('#walk-start');
    await page.waitForURL(/\/hub\.html$/);
    const exit = page.locator('#marsvet-demo-ribbon #marsvet-demo-exit');
    await expect(exit).toBeVisible();
    expect((await exit.boundingBox()).y).toBeLessThan(60);
});

test('the hub opens as the teachers found it, beside a real session that keeps every key', async ({ page, context }) => {
    await page.goto('/offline.html');
    await page.evaluate(() => {
        localStorage.setItem('marsvet-active-session', JSON.stringify({ sessionId: 'session_real', state: 'active', teacherId: 'real-uid', className: 'Real class' }));
        localStorage.setItem('marsvet-classes', JSON.stringify([{ name: 'Real class', ownerUid: 'real-uid' }]));
        localStorage.setItem('marsvet-classes-owner-uid', 'real-uid');
    });
    const before = await page.evaluate(realKeys);

    await startWalkthrough(page);
    await expect(page.locator('#mw-guide')).toContainText('a Tourism class in week 4 with a session running');
    await expect(page.locator('.mc-class-btn')).toHaveCount(1);
    await expect(page.locator('.mc-class-btn')).toContainText('Demo class (Tourism)');
    await expect(page.locator('#attn-panel')).toContainText('All teams making progress');

    await openDemoClass(page, 'Session');
    await expect(page.locator('#mc-detail-subtitle')).toContainText('Research ID: C90');
    await expect(page.locator('#mc-session-status-content')).toContainText('ACTIVE');
    await openDemoClass(page, 'Teams');
    for (const name of ['Team A', 'Team B', 'Team C', 'Team D']) {
        await expect(page.locator('#mc-sub-teams')).toContainText(name);
    }

    // The demo tab sees only its own keys; the real ones are as they were.
    const seen = await page.evaluate(() => Object.keys(window.localStorage));
    expect(seen).toContain('__fakefs');
    expect(seen).toContain('marsvet-walkthrough');
    const other = await context.newPage();
    await other.goto('/offline.html');
    expect(await other.evaluate(realKeys)).toBe(before);
    const namespaced = await other.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('demo-walk:')));
    expect(namespaced).toContain('demo-walk:__fakefs');
});

test('the alert raises Team C’s two cards, the hint reaches Team C only, and carrying on clears the rail', async ({ page }) => {
    await startWalkthrough(page);
    await goToStep(page, 'Task 4');
    await expect(page.locator('#mw-guide')).toContainText('say which team it is and send that team a hint');
    await openDemoClass(page, 'Session');
    const rail = page.locator('#attn-panel');
    await expect(rail).toContainText('All teams making progress');

    await page.click('#mw-alert');
    await expect(rail).toContainText('may be stuck');
    await expect(rail).toContainText('no writing activity');
    await expect(rail).toContainText('Team C · Recorder');
    for (const other of ['Team A', 'Team B', 'Team D']) await expect(rail).not.toContainText(other);
    await expect(page.locator('#mw-alert')).toHaveText('Let Team C carry on');

    await rail.locator('button', { hasText: 'Send hint' }).first().click();
    await expect(page.getByText('Hint sent')).toBeVisible();
    const hints = Object.values((await demoStore(page)).hints || {});
    expect(hints.map((h) => [h.teamId, h.kind])).toEqual([['demo-team-C', 'location']]);

    await page.click('#mw-alert');
    await expect(rail).toContainText('All teams making progress');
    await expect(page.locator('#mw-alert')).toHaveText('Make a team need attention');
});

test('"Show the report" opens Team A’s finished report on the Grading tab', async ({ page }) => {
    await startWalkthrough(page);
    await goToStep(page, 'Before the tasks');
    await page.click('#mw-guide [aria-label="Next step"]');
    await expect(page.locator('#mw-guide')).toContainText('finished report');
    await page.locator('#mw-guide .mw-act', { hasText: 'Show the report' }).click();
    await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText('Demo class (Tourism)');
    await expect(page.locator('#mc-detail-title .mc-week-badge')).toHaveAttribute('aria-label', 'Week 4');
    const grading = page.locator('#mc-sub-grading');
    await expect(grading).toContainText('126 words');
    await expect(grading).toContainText('Handover notes for Front Desk and Reservations.');
});

test('"Start again" brings the hub back as the teachers found it', async ({ page }) => {
    await startWalkthrough(page);
    await openDemoClass(page, 'Session');
    await page.locator('#mw-guide [aria-label="Next step"]').click();
    // A change a presenter made along the way: the Demo session ended.
    await page.evaluate(() => {
        window.MARSVET_DEMO_DB.mutate((store) => {
            Object.values(store.classSessions).forEach((s) => { s.state = 'ended'; });
        });
    });
    await goToStep(page, 'The end');
    await page.locator('#mw-guide .mw-act', { hasText: 'Start again' }).click();
    await page.waitForURL(/\/hub\.html$/);
    await expect(page.locator('#mw-guide')).toContainText('step 1 of 10');
    const store = await demoStore(page);
    expect(Object.values(store.classSessions).map((s) => s.state)).toEqual(['active']);
    await openDemoClass(page, 'Session');
    await expect(page.locator('#mc-session-status-content')).toContainText('ACTIVE');
});

test('a platform page that a link opens in a new tab stays in the demo', async ({ page, context }) => {
    // The survey link beside the printable kit (Task 6) has target="_blank"
    // and rel="noopener", so its tab started without the opener tab's session
    // storage and ran as the live platform.
    await startWalkthrough(page);
    await page.locator('.tab-nav .tab-btn', { hasText: 'Content Library' }).click();
    await page.locator('[data-cl-tab="instructional-materials"]').click();
    await page.getByRole('button', { name: 'Physical Cards (Control Condition)' }).click();
    const [tab] = await Promise.all([
        context.waitForEvent('page'),
        page.locator('a', { hasText: 'Open survey page' }).click(),
    ]);
    await tab.waitForLoadState('load');
    expect(tab.url()).toMatch(/\/paper-survey\.html$/);
    expect(await tab.evaluate(() => sessionStorage.getItem('marsvet-demo-mode'))).toBe('1');
    expect(await tab.evaluate(() => !!(window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.isolated))).toBe(true);
    expect(await tab.evaluate(() => window.MARSVET_DEMO_STORAGE.prefix)).toBe('demo-walk:');
});

test('the open demo\u2019s student entry passes its own consent form, beside a real consent decision it never touches', async ({ page, context }) => {
    // index.html reads the consent record and the font scale in its head.
    // Read from the real store, a real decision hid the demo's consent
    // screen, and the demo student saw a blank page. The open demo now
    // passes its own form by itself (js/demo-mode.js, through the form's own
    // "I agree", in the demo's namespace) and lands on Team Setup, which says
    // so; the real decision must stay exactly as it was.
    await page.goto('/offline.html');
    await page.evaluate(() => {
        localStorage.setItem('marsvet_research_consent', JSON.stringify({ consented: true, timestamp: '2026-10-01T09:00:00Z' }));
        localStorage.setItem('marsvet-font-scale', '1.25');
    });
    const before = await page.evaluate(realKeysAll);
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.waitForURL(/\/index\.html$/);
    await expect(page.locator('#landing-screen')).toBeVisible();
    await expect(page.locator('#consent-screen')).toBeHidden();
    await expect(page.locator('#consent-status-text')).toContainText('Demo:');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('marsvet_research_consent') || 'null'))).toMatchObject({ dataCollection: true });
    const other = await context.newPage();
    await other.goto('/offline.html');
    expect(await other.evaluate(realKeysAll)).toBe(before);
    // The head script ran on the demo's own keys.
    expect(await other.evaluate(() => localStorage.getItem('demo-open:marsvet-font-scale'))).toBe('1');
});
