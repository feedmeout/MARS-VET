/**
 * The live dashboard as a first-time teacher meets it, in the open demo
 * (demo.html → Enter as a teacher → Demo · Tourism & Hospitality → Session →
 * Open live dashboard), on the demo's own Firebase stand-in: nothing leaves
 * the page.
 *
 * What the page does, against the faults it replaced:
 *
 *   - the hub opened the dashboard in a new tab, with no class name and no
 *     way back → the same tab, "← Back to <class>", and the hub reopens on
 *     the class's tab the link names;
 *   - Send Hint showed nothing, a second tap sent it twice, "Hints Used"
 *     stayed 0 → the words are on the button, a toast names the team, the
 *     button rests for two seconds, Hints Used counts it;
 *   - the Broadcast dialog's Cancel was white on white;
 *   - End left an empty page → a summary, with Open grading;
 *   - on a 390 px phone a tap on a team changed only its border → a panel
 *     titled with the team's name, the hint one tap away.
 *
 * tests/unit/live-dashboard-feedback.test.mjs pins the same behaviour
 * function by function.
 */
import { test, expect } from '../fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';

test.skip(({ isMobile }) => isMobile, 'sets its own desktop and phone sizes, in the chromium project');

// The demonstration needs no third-party script or font: the stand-in
// replaces the Firebase SDK, and the pages carry their own icon set.
test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//,
        (r) => r.fulfill({ contentType: 'text/css', body: '' }));
});

const demoStore = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('__fakefs') || '{}'));
const hintsFor = async (page, teamId) => Object.values((await demoStore(page)).hints || {})
    .filter((h) => h.teamId === teamId);

async function openDashboard(page) {
    await page.goto('/demo.html');
    await page.getByRole('link', { name: 'Enter as a teacher' }).click();
    await page.waitForURL(/\/hub\.html$/);
    await page.locator('.mc-class-btn', { hasText: 'Demo · Tourism & Hospitality' }).click();
    await page.locator('#mc-class-tabs [role="tab"]', { hasText: 'Session' }).click();
    const tabs = page.context().pages().length;
    await page.locator('#mc-open-live-dashboard-btn').click();
    await page.waitForURL(/\/teacher-dashboard\/index\.html$/);
    expect(page.context().pages().length, 'the dashboard opens in the same tab').toBe(tabs);
    await expect(page.locator('.group-card')).toHaveCount(4, { timeout: 15000 });
}

test('opening a map dot shows its full station even when the map name is abbreviated', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await page.locator('.group-position[data-group-id="Team A"]').press('Enter');
    const details = page.locator('.group-details-grid');
    for (const lang of ['en', 'el']) {
        await page.locator(`.dashboard-header [data-lang=${lang}]`).press('Enter');
        const name = await page.locator('[data-marker="2"] .marker-label').textContent();
        await expect(details).toContainText(name);
        expect(await details.evaluate(el => el.scrollWidth <= el.clientWidth &&
            [...el.children].every(row => row.scrollWidth <= row.clientWidth))).toBe(true);
    }
});

// The day's free reads are used up: the page stood still, "Connected", until it was loaded again.
test('a refused listener: the page says since when there is no news, and goes on when it is heard again', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.evaluate(() => {
        window.refusedFeed = { onSnapshot(...args) { [this.answer, this.refuse] = args.slice(-2); return () => {}; } };
        window.stopFeed = MARSVET_Connection.listen(refusedFeed, () => {}, { news: 'events' });
        refusedFeed.refuse({ code: 'resource-exhausted' });
    });
    const bar = page.locator('#alert-bar'), status = page.locator('#connection-status'), rail = page.locator('#attn-panel');
    await expect(status).toHaveText('No news');
    await expect(bar).toContainText('the app has reached its limit for today. It works again at 10:00 in the morning, Greek time');
    await expect(rail).toContainText('No news since');
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    await expect(status).toHaveText('Χωρίς νέα');
    await expect(bar).toContainText('η εφαρμογή έφτασε το όριό της για σήμερα. Λειτουργεί ξανά από τις 10:00 το πρωί');
    await expect(rail).toContainText('Χωρίς νέα από τις');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.evaluate(() => stopFeed());
    await expect(status).toHaveText('Συνδεδεμένο');
    await expect(bar).not.toContainText('το όριό της');
});

// «Χρειάζονται προσοχή» left its last letter on a line of its own at 360 px.
test('phone, in Greek: no word of the four figures\' labels is cut in two', async ({ page }) => {
    await openDashboard(page);
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 740 });
        const cut = await page.locator('.kpi-label').evaluateAll((labels) => labels.flatMap((label) => {
            const text = label.firstChild;
            return [...text.data.matchAll(/\S+/g)].filter((m) => {
                const range = document.createRange();
                range.setStart(text, m.index);
                range.setEnd(text, m.index + m[0].length);
                return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
            }).map((m) => m[0]);
        }));
        expect(cut, `${width} px`).toEqual([]);
    }
});

test('all seven teams at one station can be reached on the map of a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.evaluate(() => {
        const session = Dashboard.groups['Team B'].sessions[0];
        for (const letter of 'ABCDEFG') {
            const teamId = Dashboard.groups['Team ' + letter]?.sessions[0]?.teamId || 'T-' + letter;
            Dashboard.updateGroup({ ...session, teamName: 'Team ' + letter, teamId, id: letter, currentLocationIndex: 0 }, true);
        }
        Dashboard.updateSpatialVisualization();
    });
    const markers = page.locator('#group-positions .group-position');
    await expect(markers).toHaveCount(7);
    for (const [width, height] of [[320, 640], [568, 320]]) {
        await page.setViewportSize({ width, height });
        await page.locator('#show-trails').focus();
        for (const marker of await markers.all()) {
            await page.keyboard.press('Tab');
            await expect(marker).toBeFocused();
            await expect(marker).toBeInViewport({ ratio: 1 });
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
});

test('movement trails identify each team and its stations without relying on coloured dots', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.evaluate(() => {
        // The team stands where most of its phones are, so all of them go on.
        for (const id of ['Team B', 'Team C']) {
            for (const phone of [...Dashboard.groups[id].sessions]) Dashboard.updateGroup({ ...phone, currentLocationIndex: 1 }, true);
        }
    });
    const trails = page.locator('#show-trails');
    const row = page.locator('.legend-item').filter({ hasText: 'Team B' });
    await trails.press('Space');
    await expect(page.locator('.group-trail-dot')).toHaveCount(2);
    await expect(row).toContainText('Station 1 → Station 2');
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    await expect(row).toContainText('Σταθμός 1 → Σταθμός 2');
    await expect(page.locator('.legend-item').filter({ hasText: 'Team C' })).toContainText('Σταθμός 1 → Σταθμός 2');
    await trails.press('Space');
    await expect(row).not.toContainText('→');
});

test('the teacher can tell the stations apart in the live feed without hovering', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    const stations = page.locator('#activity-feed .activity-station');
    await expect(stations.first()).toContainText('Παράδοση');
    for (const size of [100, 200]) {
        await page.addStyleTag({ content: `html { font-size: ${size}% !important }` });
        expect(await stations.evaluateAll(els => els.length > 1 && els.every(el =>
            el.scrollWidth <= el.clientWidth + 1 && el.parentElement.scrollWidth <= el.parentElement.clientWidth + 1
        ))).toBe(true);
    }
});

test('dismissing the last attention card returns to the selected priority filter', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    const dismiss = page.locator('#attn-panel .attn-dismiss');
    await expect(dismiss).toHaveCount(1);
    await dismiss.press('Enter');
    await expect(dismiss).toHaveCount(0);
    await expect(page.locator('[data-attn-filter][aria-pressed=true]')).toBeFocused();
});

test('the lesson receipt and both next steps fit at twice the text size', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await page.locator('#end-session-btn').press('Enter');
    await page.locator('.mv-dialog [data-act="ok"]').press('Enter');
    await expect(page.locator('#end-summary-title')).toBeFocused();
    expect(await page.locator('#end-summary').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const id of ['end-open-grading', 'end-new-session']) {
        await page.keyboard.press('Tab');
        await expect(page.locator('#' + id)).toBeFocused();
        await expect(page.locator('#' + id)).toBeInViewport({ ratio: 1 });
    }
});

test('both columns of quick messages stay readable on an enlarged phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    for (const lang of ['el', 'en']) {
        await page.locator(`.dashboard-header [data-lang=${lang}]`).press('Enter');
        await page.locator('.group-card[data-group-id="Team A"]').press('Enter');
        await page.locator('#quick-message-btn').press('Enter');
        const dialog = page.locator('#group-message-modal');
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('.quick-message-btn')).toHaveCount(4);
        expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth &&
            el.querySelector('.modal-close').getBoundingClientRect().width >= 24)).toBe(true);
        await page.keyboard.press('Escape');
    }
});

test('enlarged team names, support buttons and role status fit inside the team on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await page.locator('.group-card[data-group-id="Team A"]').press('Enter');
    const panel = page.locator('#team-panel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.role-status')).toHaveCount(4);
    const rows = panel.locator('.team-panel-head, .scaffold-buttons, .role-item');
    expect(await rows.evaluateAll(els => els.filter(el => el.scrollWidth > el.clientWidth + 1)
        .map(el => el.className))).toEqual([]);
    await expect(page.locator('#team-panel-close')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#team-panel-title')).toHaveText('Team A');
    expect(await page.locator('#team-panel-title').evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(80);
});

test('a Greek live dashboard reads the submitted English report in its own language', async ({ page }) => {
    await openDashboard(page);
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    await page.locator('.group-card[data-group-id="Team A"]').press('Enter');
    await page.locator('.team-report button').first().press('Enter');
    const report = page.locator('#report-dialog .report-text');
    await expect(report).toContainText('Handover notes');
    await expect(report).toHaveAttribute('lang', 'en');
    await expect(page.locator('#report-dialog-title:lang(el)')).toBeVisible();
});

test('a submitted report follows the hint and message controls in the team panel tab order', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.locator('.group-card[data-group-id="Team A"]').press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.locator('#team-panel-close')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#hint-btn')).toBeFocused();
    await page.locator('.scaffold-btn').last().press('Tab');
    await expect(page.locator('.team-report button').first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('.team-grade-link')).toBeFocused();
});

test('opening a team on the map brings focus with it and Escape goes back to the same marker', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDashboard(page);
    const marker = page.locator('.group-position[data-group-id="Team A"]');
    const title = page.locator('#team-panel-title');
    await marker.press('Enter');
    await expect(title).toBeFocused();
    await expect(title).toBeInViewport();
    await page.setViewportSize({ width: 320, height: 640 });
    await marker.press('Space');
    await expect(title).toBeFocused();
    await page.evaluate(() => Dashboard.updateSpatialVisualization());
    await page.keyboard.press('Escape');
    await expect(marker).toBeFocused();
    await expect(marker).toBeInViewport();
});

test('Tab from the last team keeps the priority filters clear of the fixed header and alerts', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDashboard(page);
    const filter = page.locator('.attn-filters button').first();
    await expect(filter).toBeVisible();
    await page.locator('.group-card').last().focus();
    await filter.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 50));
    await page.keyboard.press('Tab');
    await expect(filter).toBeFocused();
    await expect.poll(() => filter.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    })).toBe(true);
});

test('a failed live session lookup shows how to recover without offering a second start', async ({ page }) => {
    await openDashboard(page);
    await page.evaluate(async () => {
        localStorage.removeItem('marsvet-active-session');
        const db = Dashboard.db;
        const collection = db.collection;
        db.collection = function (name) {
            if (name !== 'classSessions') return collection.call(this, name);
            return {
                where() { return this; }, orderBy() { return this; }, limit() { return this; },
                async get() { throw new Error('offline'); },
            };
        };
        try { await Dashboard._initClassSession(); } finally { db.collection = collection; }
    });
    const status = page.locator('#session-status-badge');
    await expect(status).toHaveText('Session unknown — reload');
    await expect(status).toBeVisible();
    await expect(page.locator('#session-code-value')).toBeHidden();
    await expect(page.locator('#start-session-btn')).toBeHidden();
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    await expect(status).toContainText('ανανεώστε τη σελίδα');
    await page.evaluate(() => Dashboard._initClassSession());
    await expect(status).toHaveText('Ενεργό');
    // In Greek the code gives way to its badge up to 1366 px: one row at 1280 px.
    expect(await page.locator('.dashboard-header').evaluate((h) => h.offsetHeight)).toBeLessThan(80);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('#session-code-value')).toBeVisible();
    await expect(status).not.toHaveAttribute('title', /Firestore/);
});

test('lesson errors reach the teacher even when the feed shows only progress', async ({ page }) => {
    await openDashboard(page);
    await page.locator('#activity-filter').selectOption('progress');
    await page.evaluate(() => { Dashboard._sessionWrite = async () => false; });
    await page.locator('#lock-session-btn').press('Enter');
    await page.locator('.mv-dialog [data-act="ok"]').press('Enter');
    const error = page.locator('#dash-toast-alert[role="alert"]');
    await expect(error).toContainText('students can still submit');
    await expect(page.locator('#activity-feed')).not.toContainText('students can still submit');
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    await page.evaluate(() => {
        const s = Dashboard.classSession;
        s.liveStartTimeMs = Date.now() - s.durationMs - 1000;
        s.startTime = new Date(s.liveStartTimeMs).toISOString();
        return Dashboard._autoLockExpiredSession();
    });
    await expect(error).toContainText('Το κλείδωμα δεν επιβεβαιώθηκε');
    await expect(error).toContainText('πατήστε «Τέλος»');
    await expect(page.locator('#session-status-badge[role="status"]')).toContainText('χρόνος', { ignoreCase: true });
});

test('focus follows the lesson controls on lock, unlock and expiry, without interrupting messages', async ({ page }) => {
    await openDashboard(page);
    const lock = page.locator('#lock-session-btn');
    const unlock = page.locator('#unlock-session-btn');
    await lock.press('Enter');
    await page.locator('.mv-dialog [data-act="ok"]').press('Enter');
    await expect(unlock).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(lock).toBeFocused();
    const broadcast = page.locator('#broadcast-btn');
    await broadcast.focus();
    await page.evaluate(() => {
        Dashboard.classSession.state = 'locked';
        Dashboard.updateSessionLockUI();
    });
    await expect(broadcast).toBeFocused();
    await unlock.focus();
    await page.evaluate(() => {
        const s = Dashboard.classSession;
        s.liveStartTimeMs = Date.now() - s.durationMs - 1000;
        s.startTime = new Date(s.liveStartTimeMs).toISOString();
        Dashboard.updateSessionLockUI();
    });
    await expect(unlock).toBeHidden();
    await expect(page.locator('#session-status-badge')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#end-session-btn')).toBeFocused();
});

test('a locked lesson and an attention request remain legible without continuous pulsing', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openDashboard(page);
    await page.locator('#lock-session-btn').press('Enter');
    await page.locator('.mv-dialog [data-act="ok"]').press('Enter');
    await expect(page.locator('#session-status-badge')).toHaveText('Locked');
    await expect(page.locator('#kpi-alerts-card')).toHaveClass(/active/);
    const loops = () => page.evaluate(() => document.getAnimations().filter(a =>
        a.effect.getTiming().iterations === Infinity).map(a => a.animationName));
    expect(await loops()).toEqual([]);
    await expect(page.locator('#alert-bar-inner')).toHaveCSS('animation-name', 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    expect(await loops()).toEqual([]);
});

test('the offline warning and live alerts show the whole message as text grows', async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await context.setOffline(true);
    const strip = page.locator('#alert-bar');
    await expect(strip).toContainText('Χωρίς σύνδεση από', { timeout: 15000 });
    for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await expect.poll(() => strip.evaluate(el => {
            const box = el.getBoundingClientRect();
            return box.bottom <= document.querySelector('main').getBoundingClientRect().top + 1 &&
                el.scrollWidth <= el.clientWidth && [...el.querySelectorAll('.alert-item')].every(item => {
                    const r = item.getBoundingClientRect();
                    return r.top >= box.top && r.bottom <= box.bottom;
                });
        })).toBe(true);
    }
});

test('dismissing the last alert removes its button from keyboard and reading order', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDashboard(page);
    const alert = page.locator('#alert-bar').getByRole('button');
    await alert.press('Enter');
    await page.locator('#alert-modal .modal-footer .btn-secondary').press('Enter');
    await expect(page.locator('#alert-bar')).not.toHaveClass(/active/);
    await expect(alert).toHaveCount(0);
    await expect(page.locator('#kpi-alerts-card')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#alert-modal')).toBeHidden();
    await expect(page.locator('#attn-panel')).toBeFocused();
});

test('a live update keeps the exact team, map dot, report or alert in focus', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDashboard(page);
    const team = page.locator('.group-card[data-group-id="Team C"]');
    await team.focus();
    await page.evaluate(() => Dashboard.renderGroups());
    await expect(team).toBeFocused();
    await page.evaluate(() => Dashboard.renderGroupCard('Team C'));
    await expect(team).toBeFocused();
    const dot = page.locator('.group-position[data-group-id="Team A"]');
    await dot.focus();
    await page.evaluate(() => Dashboard.updateSpatialVisualization());
    await expect(dot).toBeFocused();
    await page.keyboard.press('Enter');
    for (const selector of ['.team-reports [data-draft]', '.team-grade-link']) {
        const action = page.locator(selector).first();
        await action.focus();
        await page.evaluate(() => Dashboard.updateGroupDetails('Team A'));
        await expect(action).toBeFocused();
    }
    const alert = page.locator('#alert-bar [data-alert-id]').first();
    await alert.focus();
    await page.evaluate(() => Dashboard.updateAlertBar());
    await expect(alert).toBeFocused();
    await team.focus();
    await page.evaluate(() => Dashboard.removeGroup('Team C'));
    await expect(page.locator('#group-filter')).toBeFocused();
});

test.describe('a teacher using a touchscreen', () => {
    test.use({ hasTouch: true, viewport: { width: 320, height: 640 } });
    test('a single notice can be dismissed without first hovering a pointer', async ({ page }) => {
        await openDashboard(page);
        const dismiss = page.locator('#attn-panel .attn-dismiss').first();
        await expect(dismiss).toBeVisible();
        expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
        await expect(dismiss).toHaveCSS('opacity', '1');
        await dismiss.tap();
        await expect(page.locator('#attn-panel .attn-card')).toHaveCount(0);
    });
});

test('the priority filters and hint fit a 320 px phone with enlarged labels', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    const panel = page.locator('#attn-panel');
    await expect(panel.locator('.attn-action').first()).toBeVisible();
    // Include fixed-size labels when doubling the text.
    await panel.evaluate(root => {
        const nodes = [...root.querySelectorAll('*')];
        const sizes = nodes.map(el => parseFloat(getComputedStyle(el).fontSize));
        nodes.forEach((el, i) => { el.style.fontSize = 2 * sizes[i] + 'px'; });
    });
    const last = panel.locator('.attn-filters button').last();
    await last.focus();
    await expect(last).toBeInViewport({ ratio: 0.99 });
    expect(await panel.evaluate(el =>
        document.documentElement.scrollWidth <= innerWidth &&
        el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
});

test('filters and the trails switch stay inside their section at 320 px with double text', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    for (const lang of ['el', 'en']) {
        await page.locator('.dashboard-header [data-lang=' + lang + ']').press('Enter');
        for (const id of ['group-filter', 'show-trails', 'activity-filter']) {
            const control = page.locator('#' + id);
            await control.focus();
            await expect(control).toBeInViewport({ ratio: 0.99 });
            expect(await control.evaluate(c => {
                const head = c.closest('.section-header');
                return head.scrollWidth <= head.clientWidth && c.getBoundingClientRect().right <= innerWidth;
            })).toBe(true);
        }
    }
});

test('lesson figures and their labels fit their own cards with 200% text', async ({ page }) => {
    await openDashboard(page);
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    const row = page.locator('.kpi-row');
    for (const width of [320, 980, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth &&
            [...el.querySelectorAll('.kpi-content')].every(c => {
                const card = c.parentElement.getBoundingClientRect();
                const box = c.getBoundingClientRect();
                return box.left >= card.left && box.right <= card.right && c.scrollWidth <= c.clientWidth + 1;
            }))).toBe(true);
    }
});

test('the connection, clock, lesson controls and language switch fit at 320 px and 200% text', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openDashboard(page);
    await page.locator('.dashboard-header [data-lang=el]').press('Enter');
    const header = page.locator('.dashboard-header');
    const fit = async () => {
        await expect(header.locator('.status-text')).toBeInViewport({ ratio: 0.99 });
        await expect(header.locator('#session-time')).toBeVisible();
        await expect(header.locator('#session-code-value')).toBeVisible();
        await expect.poll(() => header.evaluate(h => {
            const rect = s => h.querySelector(s).getBoundingClientRect();
            const back = rect('#back-link');
            const lang = rect('.mv-lang-switch');
            return h.scrollWidth <= h.clientWidth + 1 &&
                (back.bottom <= lang.top || back.right <= lang.left || back.top >= lang.bottom) &&
                rect('#export-btn').right <= innerWidth && lang.right <= innerWidth &&
                h.getBoundingClientRect().bottom <= document.querySelector('main').getBoundingClientRect().top + 1;
        })).toBe(true);
    };
    await fit();
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await fit();
    await page.setViewportSize({ width: 1440, height: 900 });
    await fit();
    await header.locator('[data-lang=en]').press('Enter');
    await fit();
});

test('desktop: the header names the class, a hint answers, Message all and End say what they did', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDashboard(page);

    // One story on every screen: the team the rail
    // names reads "needs help" and was last active minutes ago, Team A's
    // report is on its card, and every feed row names a team.
    const teamC = page.locator('.group-card[data-group-id="Team C"]');
    await expect(teamC.locator('.group-status')).toHaveText('needs help', { timeout: 30000 });
    await expect(teamC.locator('.metric-item', { hasText: /last active/i }).locator('.metric-value')).toHaveText(/^\d+m$/);
    await expect(page.locator('.group-card[data-group-id="Team A"] .group-writing')).toContainText('1 other report sent');
    const rows = page.locator('#activity-feed .activity-item');
    await expect(rows.first()).toBeVisible();
    for (const text of await rows.allInnerTexts()) expect(text).toMatch(/Team [A-D]/);

    // The way back, and buttons with words.
    await expect(page.locator('#back-link')).toHaveText(/Back to Demo · Tourism & Hospitality/);
    for (const name of ['Lock the session', 'End the session', 'Message all teams', 'Export the session data']) {
        await expect(page.getByRole('button', { name })).toBeVisible();
    }

    // No team chosen yet: the actions say so.
    await page.locator('#hint-btn').click();
    await expect(page.locator('#dash-toast')).toHaveText('Choose a team first: select one in the Teams list.');
    expect(await hintsFor(page, 'demo-team-B')).toHaveLength(0);

    // Choose Team B: its name heads the panel, and the hint's words are on
    // the button before it is pressed.
    await page.locator('.group-card[data-group-id="Team B"]').click();
    await expect(page.locator('#team-panel-title')).toHaveText('Team B');
    await expect(page.locator('#actions-title')).toHaveText('Send to Team B');
    const words = (await page.locator('#hint-preview').innerText()).trim();
    expect(words).toMatch(/^“.+”$/);

    // A double tap sends one hint, and the page says so.
    await page.locator('#hint-btn').dblclick();
    await expect(page.locator('#dash-toast')).toHaveText('Hint sent to Team B');
    await expect(page.locator('#hint-btn')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#hint-btn .btn-text')).toHaveText('Sent ✓');
    await expect.poll(async () => (await hintsFor(page, 'demo-team-B')).length).toBe(1);
    const [hint] = await hintsFor(page, 'demo-team-B');
    expect('“' + hint.text + '”').toBe(words);
    await expect(page.locator('#hints-used-value')).toHaveText('1');
    await expect(page.locator('#hints-used-note')).toHaveText('1 sent by you · 0 opened by the team');
    await expect(page.locator('#hint-btn')).not.toHaveAttribute('aria-disabled', 'true', { timeout: 5000 });
    await expect(page.locator('#hint-btn .btn-text')).toHaveText('Send Hint');

    // A typed message: the box empties and the toast names the team.
    await page.locator('#group-message').fill('Check the winter rates before you answer.');
    await page.locator('#group-send-btn').click();
    await expect(page.locator('#group-message')).toHaveValue('');
    await expect(page.locator('#dash-toast')).toHaveText('Message sent to Team B');

    // From a team to its report: Team A's panel lists
    // the report it sent; Read report opens it; Open grading goes to the
    // class's Grading tab.
    await page.locator('.group-card[data-group-id="Team A"]').click();
    const reports = page.locator('#group-details-body .team-reports');
    await expect(reports).toContainText('Station 1 · 126 words');
    await reports.getByRole('button', { name: 'Read report' }).click();
    const report = page.locator('#report-dialog');
    await expect(report).toBeVisible();
    await checkDashboardCard(report);
    await expect(report.locator('h2')).toHaveText('Team A · station 1 report');
    await expect(report).toContainText('Handover notes for Front Desk and Reservations.');
    await expect(report.getByRole('link', { name: 'Open grading' })).toHaveAttribute('href', '../hub.html#class-grading');
    await page.evaluate(() => Dashboard.updateGroupDetails('Team A'));
    await report.getByRole('button', { name: 'Close' }).click();
    await expect(report).toBeHidden();
    await expect(reports.getByRole('button', { name: 'Read report' })).toBeFocused();
    await expect(page.locator('#group-details-body .team-grade-link')).toHaveAttribute('href', '../hub.html#class-grading');

    // The map names its teams.
    const legend = page.locator('#spatial-legend');
    for (const name of ['Team A', 'Team B', 'Team C', 'Team D']) await expect(legend).toContainText(name);
    await expect(page.locator('.spatial-section')).not.toContainText('Team slot');
    await expect(page.locator('.spatial-section')).not.toContainText('Hover');

    // Nothing critical or serious for axe on the dashboard, the DEMO bar
    // included (it was left out while the demo's ribbon failed contrast; it
    // passes).
    const axe = await new AxeBuilder({ page }).analyze();
    const bad = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);

    // Message all: a Cancel that can be seen, a Send that says how many.
    await page.getByRole('button', { name: 'Message all teams' }).click();
    const cancel = page.locator('#broadcast-modal .modal-footer button', { hasText: 'Cancel' });
    await expect(cancel).toBeVisible();
    await checkDashboardCard(page.locator('#broadcast-modal'));
    const look = await cancel.evaluate((b) => { const s = getComputedStyle(b); return { color: s.color, bg: s.backgroundColor }; });
    expect(look.color, 'Cancel was white on white').not.toBe(look.bg);
    expect(look.color).not.toBe('rgb(255, 255, 255)');
    await expect(page.locator('#broadcast-send-btn')).toHaveText('Send to all 4 teams');
    await page.locator('#broadcast-message').fill('Five minutes left: finish your reports.');
    await page.locator('#broadcast-send-btn').click();
    await expect(page.locator('#dash-toast')).toHaveText('Message sent to 4 teams');

    // Lock and End ask different things.
    await page.getByRole('button', { name: 'Lock the session' }).click();
    const question = page.locator('main > .mv-dialog');
    await expect(question).toHaveCSS('position', 'static');
    await expect(question).toContainText('Pause submissions');
    await expect(page.locator('.mv-dialog')).toContainText('You can unlock');
    await page.locator('.mv-dialog [data-act="cancel"]').click();
    await page.getByRole('button', { name: 'End the session' }).click();
    await expect(page.locator('.mv-dialog')).toContainText('Finish the session for everyone');
    await expect(page.locator('.mv-dialog')).toContainText('cannot be undone');
    await page.locator('.mv-dialog [data-act="ok"]').click();

    // After End: a summary, not an empty page.
    const summary = page.locator('#end-summary');
    await expect(summary).toBeVisible();
    await expect(summary.locator('h2')).toHaveText(/^Session ended at \d{1,2}[:.]\d{2}/);
    await expect(summary).toContainText('Demo · Tourism & Hospitality · 4 teams took part.');
    await expect(page.locator('#start-session-btn')).toBeHidden();
    await expect(page.locator('#groups-grid')).toContainText('The session has ended');

    // It stays ended on a reload: the summary, no team, nothing
    // live.
    const endedView = async () => {
        await expect(summary).toBeVisible({ timeout: 15000 });
        await expect(summary).toContainText('Demo · Tourism & Hospitality · 4 teams took part.');
        await expect(page.locator('.group-card')).toHaveCount(0);
        await expect(page.locator('#connection-status')).toBeHidden();
        await expect(page.locator('#broadcast-btn')).toBeHidden();
    };
    await page.reload();
    await endedView();

    // Open grading: the hub, on the class's Grading tab.
    await summary.getByRole('link', { name: 'Open grading' }).click();
    await page.waitForURL(/\/hub\.html#class-grading$/);
    await expect(page.locator('#mc-class-tabs [aria-selected="true"]')).toHaveText(/Grading/);
    await expect(page.locator('#mc-detail-title')).toContainText('Demo · Tourism & Hospitality');

    // And on Back.
    await page.goBack();
    await page.waitForURL(/\/teacher-dashboard\/index\.html$/);
    await endedView();
});

test('without a connection the page says so, judges no team, and goes on by itself', async ({ page, context }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDashboard(page);
    const status = page.locator('#connection-status'), strip = page.locator('#alert-bar'), panel = page.locator('#attn-panel');
    await expect(status).toHaveText('Connected');
    await expect(panel).toContainText('Team C', { timeout: 30000 });

    await context.setOffline(true);
    await expect(status).toHaveText('No connection', { timeout: 15000 });
    await expect(strip).toHaveText(/No connection since \d+:\d\d.*The teams are shown as they were then\./);
    await expect(panel).toContainText('Team C');
    await expect(panel.locator('.attn-panel-footer')).toContainText('No connection since');
    await panel.getByRole('button', { name: 'Clear all' }).click();
    await expect(panel).toContainText('No news from the teams');

    await context.setOffline(false);
    await expect(status).toHaveText('Connected', { timeout: 15000 });
    await expect(strip).not.toContainText('No connection');
    await expect(panel.locator('.attn-panel-footer')).toHaveText('Live');
});

test('after the lesson\'s time there is nothing to unlock, on the live page and in the hub', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDashboard(page);
    const badge = page.locator('#session-status-badge'), unlock = page.locator('#unlock-session-btn');
    await page.locator('#lock-session-btn').click();
    await page.getByRole('dialog').or(page.getByRole('alertdialog')).last().getByRole('button', { name: 'Lock' }).click();
    await expect(badge).toHaveText('Locked');
    await expect(unlock, 'a pause can be ended').toBeVisible();

    // The time runs out during the pause.
    await page.evaluate(() => {
        const s = Dashboard.classSession, start = Date.now() - s.durationMs - 1000;
        return Dashboard.db.collection('classSessions').doc(s.sessionId)
            .update({ liveStartTimeMs: start, startTime: new Date(start).toISOString() });
    });
    await expect(badge).toHaveText('Time is up');
    await expect(unlock).toBeHidden();
    await expect(page.locator('#end-session-btn')).toBeVisible();
    await expect(page.locator('#attn-panel')).toContainText('Time is up', { timeout: 30000 });

    await page.locator('#back-link').click();
    await page.waitForURL(/\/hub\.html/);
    const card = page.locator('#mc-session-status-content');
    await expect(card).toContainText('TIME IS UP');
    await expect(card).toContainText('The app sends open reports as they stand when time runs out. Press End Session');
    await expect(page.getByRole('button', { name: 'End Session' })).toBeVisible();
});

test('phone: short team rows, and a tap opens the team below the list with the hint one tap away', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openDashboard(page);

    // Four figures in one short row, team rows, and a page far shorter than
    // the 4,533 px of the earlier layout.
    const tops = await page.locator('.kpi-card').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size, 'the four figures share one row').toBe(1);
    const rowHeight = await page.locator('.group-card').first().evaluate((e) => e.getBoundingClientRect().height);
    expect(rowHeight).toBeLessThan(120);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(2600);
    await expect(page.locator('#lock-session-btn .btn-label')).toBeVisible();

    const card = page.locator('.group-card[data-group-id="Team C"]');
    await card.click();
    const panel = page.getByRole('region', { name: 'Team C', exact: true });
    await expect(panel).toBeVisible();
    await expect(panel).toHaveCSS('position', 'static');
    await expect(page.locator('#team-panel-title')).toBeFocused();
    await expect(page.locator('#team-panel-backdrop')).toHaveCount(0);
    expect(await panel.evaluate(el => el.getBoundingClientRect().top >=
        document.querySelector('.groups-section').getBoundingClientRect().bottom)).toBe(true);
    await expect(page.locator('#hint-btn')).toBeInViewport();
    await page.locator('#hint-btn').click();
    await expect(page.locator('#dash-toast')).toHaveText('Hint sent to Team C');
    await expect.poll(async () => (await hintsFor(page, 'demo-team-C')).length).toBe(1);

    // Escape closes it and puts the teacher back on the team.
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page.locator('#team-panel')).not.toBeInViewport();
    await expect(card).toBeFocused();
});

async function checkDashboardCard(card) {
    await expect(card).toHaveCSS('position', 'static');
    await expect(card).toHaveRole('dialog');
    await expect(card.page().locator('#dash-toast')).not.toHaveAttribute('inert', '');
    await expect(card).toHaveAccessibleName(/.+/);
    await expect(card).toBeInViewport();
    expect(await card.evaluate(el => el === document.querySelector('main').firstElementChild &&
        !el.closest('[inert]') && el.contains(document.activeElement))).toBe(true);
    await expect(card.page().locator('.main-grid')).toHaveAttribute('inert', '');
}

test('at 1200 px Quick Message and the session code open in the page and return focus', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await openDashboard(page);
    await page.locator('.group-card[data-group-id="Team C"]').click();
    await expect(page.locator('#team-panel')).toHaveCSS('position', 'static');
    const opener = page.locator('#quick-message-btn');
    await opener.click();
    await checkDashboardCard(page.locator('#group-message-modal'));
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    await expect(page.locator('#team-panel')).toBeVisible();
    await page.evaluate(() => Dashboard.showSessionCodePopup('123456'));
    const code = page.locator('#session-code-modal');
    await checkDashboardCard(code);
    await code.getByRole('button', { name: 'Got it' }).click();
    await expect(code).toHaveCount(0);
    await expect(opener).toBeFocused();
});
