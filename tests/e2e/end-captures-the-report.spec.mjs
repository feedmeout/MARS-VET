/**
 * The lesson's end captures the station's report however the Recorder left
 * it: under Submit's open review, or on the station page with the draft saved.
 * Never another station's text. (Codex QA on ff6500c; unit tests in
 * tests/unit/end-captures-the-report.test.mjs.)
 *
 * The end is played as session-timer.js plays it, through
 * SessionTimer.autoSubmitWriting, which the deadline and the teacher's End
 * both reach (handleExpiration).
 *
 * Run via:  cd tests && npx playwright test e2e/end-captures-the-report.spec.mjs
 */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null } });

async function recorderWriting(page) {
    await page.addInitScript(() => {
        localStorage.setItem('marsvet_research_consent', JSON.stringify({
            dataCollection: true, timestamp: new Date().toISOString(), version: '1.0',
        }));
        localStorage.setItem('mars-vet:tour-seen-v1', '1');
        localStorage.setItem('marsvet-condition', JSON.stringify({
            condition: 'AR_ASYMMETRIC', assignedAt: new Date().toISOString(), method: 'manual',
        }));
    });
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.app && window.SessionTimer && window.SCENARIOS_DATA?.tourism?.scenarios?.length));
    await page.evaluate(() => {
        const app = window.app;
        window.__sent = [];
        window.__events = [];
        window.__starts = 0;
        if (window.LA) {
            const track = window.LA.trackWritingSubmission;
            window.LA.trackWritingSubmission = function (idx, text) { window.__sent.push({ idx, text }); return track && track.apply(this, arguments); };
            const log = window.LA.logEvent.bind(window.LA);
            window.LA.logEvent = (type, data) => { window.__events.push(type); return log(type, data); };
            // As in a lesson: the end's "nothing written" event is logged
            // only for an active analytics session.
            window.LA.isActive = true;
            const we = window.LA.trackWritingEvent;
            window.LA.trackWritingEvent = function (kind) { if (kind === 'start') window.__starts++; return we && we.apply(this, arguments); };
        }
        window.MARSVET_RecorderSeat = { enter() {}, leave() {}, state: () => ({ holder: 'recorder', reason: 'present' }) };
        app.currentSpecialization = 'tourism';
        app.currentScenario = window.SCENARIOS_DATA.tourism.scenarios.find((s) => s.id === 'tourism-02');
        app.currentLocationIndex = 0;
        app.currentRole = 'recorder';
        app.teamId = 'team_e2e';
        app.teamCode = 'TEAM-E2E';
        app.studentId = 'S001';
        app._getEffectiveRoles = () => ['recorder'];
        app.showScreen('writing-screen');
        app.showWritingTask();
    });
    await expect(page.locator('#writing-screen')).toHaveClass(/active/);
}

/** Fill every blank of the station's form (or its free-text box), as the team did. */
async function fill(page) {
    await page.evaluate(() => {
        const inputs = document.querySelectorAll('#structured-response input.template-field');
        if (inputs.length) {
            inputs.forEach((el, i) => { el.value = 'answer ' + (i + 1) + ' about the guest room'; el.dispatchEvent(new Event('input', { bubbles: true })); });
        } else {
            const ta = document.getElementById('team-response');
            ta.value = 'The guest reported that the air conditioning in room 401 is not working and asked for a new room.';
            ta.dispatchEvent(new Event('input', { bubbles: true }));
        }
        window.app.saveDraft(true);
    });
}

const state = (page) => page.evaluate(() => ({
    sent: window.__sent.length,
    noSubmission: window.__events.filter((t) => t === 'session_expired_no_submission').length,
    starts: window.__starts,
    submitting: !!window.app._submitting,
}));

test('a full phone keeps the unsaved draft warning until a real save', async ({ page, context }) => {
    await recorderWriting(page);
    await context.setOffline(true);
    await expect(page.locator('#writing-offline-state')).toBeVisible();
    await page.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key === 'marsvet-responses') throw new DOMException('Full', 'QuotaExceededError');
            return set.call(this, key, value);
        };
        window.freeSpace = () => { Storage.prototype.setItem = set; };
    });
    await fill(page);
    const card = page.locator('#writing-offline-state');
    await expect(card).toContainText('Free up some space', { timeout: 2000 });
    await expect(card).not.toContainText('saved locally');
    await expect(page.locator('#offline-indicator')).not.toContainText('will sync', { timeout: 1000 });
    await context.setOffline(false);
    await expect(page.locator('.reconnected-message')).toContainText('Save your draft again');
    await context.setOffline(true);
    await page.evaluate(() => window.freeSpace());
    await fill(page);
    await expect(card).toContainText('saved locally');
    expect(await page.evaluate(() => !!localStorage.getItem('marsvet-responses'))).toBe(true);
});

test('Submit pressed and its review left open: the end closes it and captures the report', async ({ page }) => {
    await recorderWriting(page);
    await fill(page);
    await page.evaluate(() => { window.app.submitWritingTask(); });
    await expect(page.locator('.ms-submit-review')).toBeVisible();
    await page.evaluate(() => window.SessionTimer.autoSubmitWriting());
    await expect.poll(async () => (await state(page)).sent).toBe(1);
    await expect(page.locator('.ms-submit-review')).toHaveCount(0);
    expect((await state(page)).submitting).toBe(false);
});

test('back on the station page with the draft saved: the end reopens it quietly and captures it', async ({ page }) => {
    await recorderWriting(page);
    await fill(page);
    const startsBefore = (await state(page)).starts;
    await page.evaluate(() => window.app.showScreen('ar-screen'));
    await page.evaluate(() => window.SessionTimer.autoSubmitWriting());
    await expect.poll(async () => (await state(page)).sent).toBe(1);
    const s = await state(page);
    expect(s.noSubmission).toBe(0);
    expect(s.starts).toBe(startsBefore);
});

test('at the next station, the previous station\'s draft is never sent as its report', async ({ page }) => {
    await recorderWriting(page);
    await fill(page);
    await page.evaluate(() => { window.app.showScreen('ar-screen'); window.app.currentLocationIndex = 1; });
    await page.evaluate(() => window.SessionTimer.autoSubmitWriting());
    await page.waitForTimeout(500);
    const s = await state(page);
    expect(s.sent).toBe(0);
    expect(s.noSubmission).toBe(1);
});
