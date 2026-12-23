/**
 * A teacher's Lock in the middle of a lesson is a pause, and the student's
 * screens say so.
 *
 * Codex QA on 7ea9884, Tourism Week 2 with four learners: the teacher's Lock
 * showed "Session Complete" ("Your session has ended") on every device that
 * had started, and the class banner offered "Continue independently", which
 * would take a student out of a class about to go on (and sat just above the
 * viewport). After Unlock, two learners saw "Leave" on the banner, pressed
 * it, lost the banner and stayed in the lesson. The banner read the lesson's
 * clock from the app's cache, which the Lock had deleted and the Unlock had
 * not yet re-written.
 *
 * Now: a Lock before the clock runs out (app.js _isPausedLock) shows "Class
 * paused" on the app and the AR page, and the banner says the teacher paused
 * the class, with no button. The banner reads the lesson's clock from the
 * session record as well, so Leave stays withheld in a running lesson. End
 * and the deadline still read "Session Complete", and a paused screen moves
 * on to it when the teacher ends the lesson. Right after an end, the banner
 * offers nothing either: the Session Complete page holds the next step.
 *
 * Run via:  cd tests && npx playwright test e2e/lock-is-a-pause.spec.mjs
 */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null } });

const MIN = 60 * 1000;

/** The device linked to a class session in the given state, its clock `startedAgo` ms old. */
async function linked(page, { state, startedAgo = 5 * MIN, duration = 45 * MIN, cache = false, endedMarker = false, endedAgo = null }) {
    await page.addInitScript(({ state, startedAgo, duration, cache, endedMarker, endedAgo }) => {
        if (endedMarker) {
            localStorage.setItem('marsvet-live-session-ended', JSON.stringify({
                sessionId: 'sess_lock', classId: 'class_e2e', endedAt: Date.now() - 60 * 1000, midLesson: false,
            }));
        }
        const start = Date.now() - startedAgo;
        const fs = JSON.parse(localStorage.getItem('__fakefs') || '{}');
        fs.classSessions = fs.classSessions || {};
        fs.classSessions.sess_lock = {
            state, className: 'E2E Class', classCode: 'E2E', liveStartTimeMs: start, durationMs: duration,
        };
        if (endedAgo !== null) fs.classSessions.sess_lock.endTime = new Date(Date.now() - endedAgo).toISOString();
        localStorage.setItem('__fakefs', JSON.stringify(fs));
        localStorage.setItem('marsvet-active-class-session', JSON.stringify({
            sessionId: 'sess_lock', classCode: 'E2E', className: 'E2E Class', scenarioId: 'tourism-02',
        }));
        if (cache) {
            localStorage.setItem('marsvet-live-cache', JSON.stringify({
                sessionId: 'sess_lock', liveStartTimeMs: start, durationMs: duration, endMs: start + duration,
            }));
        }
        localStorage.setItem('mars-vet:tour-seen-v1', '1');
    }, { state, startedAgo, duration, cache, endedMarker, endedAgo });
    await page.goto('/index.html', { waitUntil: 'load' });
}

const banner = (page) => page.locator('#session-resume-banner');

test('a Lock in a running lesson: the banner says the teacher paused the class, and offers nothing to leave by', async ({ page }) => {
    await linked(page, { state: 'locked' });
    await expect(banner(page)).toContainText('Your teacher has paused the class.');
    await expect(banner(page).locator('[data-srb-action]')).toHaveCount(0);
});

test('after Unlock, before the app has re-written its clock, the banner still offers no Leave', async ({ page }) => {
    await linked(page, { state: 'active', cache: false });
    await expect(banner(page)).toContainText('E2E Class');
    await page.waitForTimeout(300);
    await expect(banner(page).locator('[data-srb-action]')).toHaveCount(0);
});

test('an ended lesson: the banner says so and offers Continue independently, as before', async ({ page }) => {
    await linked(page, { state: 'ended', startedAgo: 50 * MIN });
    await expect(banner(page)).toContainText('Your class session has ended.');
    await expect(banner(page).locator('[data-srb-action]')).toContainText('Continue independently');
});

test('right after End, the Session Complete page holds the next step: the banner offers nothing', async ({ page }) => {
    // Codex QA on 7ea9884: "Continue independently" sat above the page, out
    // of reach, and only cleared the class link.
    await linked(page, { state: 'ended', startedAgo: 20 * MIN, endedMarker: true });
    await expect(banner(page)).toContainText('Your class session has ended.');
    await page.waitForTimeout(300);
    await expect(banner(page).locator('[data-srb-action]')).toHaveCount(0);
});

test('right after End, before the device writes its marker: the record\'s own end time withholds the button', async ({ page }) => {
    // Codex QA on ff6500c: after Lock, Unlock and End the devices that had
    // opened AR kept the button; the banner was drawn before the marker.
    await linked(page, { state: 'ended', startedAgo: 20 * MIN, endedAgo: MIN });
    await expect(banner(page)).toContainText('Your class session has ended.');
    await page.waitForTimeout(300);
    await expect(banner(page).locator('[data-srb-action]')).toHaveCount(0);
});

test('a lesson past its clock that still reads active: Leave comes back, as before', async ({ page }) => {
    await linked(page, { state: 'active', startedAgo: 50 * MIN });
    await expect(banner(page).locator('[data-srb-action]')).toContainText('Leave');
});

test('the app: a pause reads "Class paused", and an End after it moves on to Session Complete', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.SessionTimer && window.mvSessionScreen));
    await page.evaluate(() => window.SessionTimer.showExpirationModal({ midLesson: true }));
    const screen = page.locator('#session-expired-modal');
    await expect(screen).toContainText('Class paused');
    await expect(screen).toContainText('Your teacher has paused the class.');
    await expect(screen).not.toContainText('Session Complete');
    await page.evaluate(() => window.SessionTimer.showExpirationModal({ midLesson: true }));
    await expect(page.locator('#session-expired-modal')).toHaveCount(1);
    await page.evaluate(() => window.SessionTimer.showExpirationModal({}));
    await expect(page.locator('#session-expired-modal')).toHaveCount(1);
    await expect(page.locator('#session-expired-modal')).toContainText('Session Complete');
});

test('the app decides a pause from the teacher\'s times: a Lock before the clock\'s end, not at it, not an End, and only until the time is up', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.app);
    const r = await page.evaluate(() => {
        const start = Date.now() - 20 * 60000;
        const doc = (state, lockedAtMin, extra = {}) => ({
            state, liveStartTimeMs: start, durationMs: 45 * 60000,
            lockedAt: new Date(start + lockedAtMin * 60000).toISOString(), ...extra,
        });
        const p = (d) => window.app._isPausedLock(d);
        return {
            mid: p(doc('locked', 10)),
            timeUp: p(doc('locked', 10, { liveStartTimeMs: start - 26 * 60000 })),
            deadline: p(doc('locked', 45)),
            late: p(doc('locked', 46)),
            ended: p(doc('ended', 10)),
            replaced: p(doc('locked', 10, { endedReason: 'replaced' })),
            noTime: p({ state: 'locked', liveStartTimeMs: start, durationMs: 45 * 60000 }),
            none: p(null),
        };
    });
    expect(r).toEqual({ mid: true, timeUp: false, deadline: false, late: false, ended: false, replaced: false, noTime: false, none: false });
});

test('the AR page: a pause reads "Class paused", the end "Session Complete"', async ({ page }) => {
    for (const [midLesson, title] of [[true, 'Class paused'], [false, 'Session Complete']]) {
        await page.addInitScript((m) => {
            localStorage.setItem('marsvet-live-session-ended', JSON.stringify({
                sessionId: 'sess_lock', classId: 'class_e2e', endedAt: Date.now() - 1000, midLesson: m,
            }));
        }, midLesson);
        await page.goto('/scene-viewer.html?scenario=tourism-02&location=0&lang=en', { waitUntil: 'load' });
        await expect(page.locator('#ar-session-over-overlay')).toContainText(title);
    }
});
