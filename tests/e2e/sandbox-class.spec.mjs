/**
 * Default Class (testing sandbox) — class screen coherence.
 *
 * The sandbox is now a TRUE REPLICA of a live class: the
 * student app respects the teacher's per-class week pointer for MARS-1234
 * teams too (the old "week 999" all-unlock sentinel is gone). And the class
 * detail view is a tab strip — Settings · Teams · Session · Grading — with
 * no Overview dashboard: the old "Student app access" card
 * and the "This class is on Week N — Unlock Week N+1" CTA no longer exist
 * for ANY class; the week pointer is the "Curriculum week" dropdown on the
 * Settings tab, which is the default landing tab.
 *
 * What still distinguishes the sandbox from a real class, and what the
 * spec pins:
 *   - the detail header names "Default Class" with a "Testing sandbox"
 *     badge (no week), while a real class carries its week badge ("W1");
 *   - Settings offers "Reset sandbox" instead of the "Delete the class"
 *     danger zone;
 *   - both class kinds share the same Curriculum-week selector, and the
 *     retired dashboard/unlock-CTA copy never renders for either;
 *   - only the sandbox has no name field, and on the Greek hub it goes by a
 *     Greek name, on the first screen of a teacher without a class too.
 *
 * Uses the same fake-Firebase fixture as scene-builder.spec.mjs so
 * hub.html's auth gate passes without a live project.
 */

import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');

async function installFakeFirebase(context) {
    await context.route('**/firebase-config.js', (route) => route.fulfill({
        contentType: 'application/javascript',
        body: FAKE_FIREBASE,
    }));
    await context.route('**/vendor/firebase/**', (route) => route.fulfill({
        contentType: 'application/javascript',
        body: '/* stubbed by sandbox-class.spec */',
    }));
}

test('sandbox class opens on Teams, its Settings tab with Reset-sandbox; real classes get the same week control plus Delete', async ({ context, page }) => {
    await installFakeFirebase(context);
    await page.goto('/hub.html', { waitUntil: 'load' });

    // ── Default Class (synthesised sandbox) ──
    await page.evaluate(() => {
        window.gotoTab('my-classes');
        window.mcSelectClass('Default Class');
    });

    // Header: the sandbox badge, in words, instead of a week number.
    await expect(page.locator('#mc-detail-title .mc-class-label')).toHaveText('Default Class');
    await expect(page.locator('#mc-detail-title .mc-week-badge')).toHaveText('Testing sandbox');

    // With a class selected, the no-class empty-state holder is hidden and
    // the class opens on its Teams tab; Settings is one tab away.
    await expect(page.locator('#mc-v2-class-screen')).toBeHidden();
    await expect(page.locator('#mc-sub-teams')).toBeVisible();
    await expect(page.locator('#mc-class-tabs [role="tab"]')).toHaveText(['Teams', 'Session', 'Grading', 'Settings']);
    await page.evaluate(() => window.mcV2ShowTab('settings'));
    const settings = page.locator('#mc-sub-settings');
    await expect(settings).toBeVisible();

    // The week pointer is the shared Curriculum-week dropdown now.
    await expect(settings).toContainText('Curriculum week');
    await expect(settings.locator('#mc-settings-week')).toHaveValue('1');

    // Sandbox danger zone: Reset, never Delete.
    await expect(settings).toContainText('Reset sandbox');
    await expect(settings).not.toContainText('Delete the class');
    // It keeps its name: its lesson and its ready team find each other by it.
    await expect(settings.locator('#mc-settings-rename-input')).toHaveCount(0);

    // The retired Overview dashboard never renders: no "Student app access"
    // card and no week-unlock CTA anywhere in the My Classes view.
    const myClasses = page.locator('#my-classes');
    await expect(myClasses).not.toContainText('Student app access');
    await expect(myClasses).not.toContainText('Unlock Week');

    // ── A real class shares the same Settings flow, minus sandbox affordances ──
    await page.evaluate(async () => {
        const classes = window.getClasses() || [];
        classes.push({ name: 'Real Class', week: 1, track: 'hvac' });
        await window.saveClasses(classes, classes.at(-1));
        window.mcSelectClass('Real Class');
        window.mcV2ShowTab('settings');
    });

    // Real classes carry the week badge in the header.
    await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText('Real Class');
    await expect(page.locator('#mc-detail-title .mc-week-badge')).toHaveAttribute('aria-label', 'Week 1');

    // Same Curriculum-week selector, pointing at the class's week.
    await expect(settings).toBeVisible();
    await expect(settings).toContainText('Curriculum week');
    await expect(settings.locator('#mc-settings-week')).toHaveValue('1');

    // Real-class danger zone: Delete, never Reset.
    await expect(settings).toContainText('Delete the class');
    await expect(settings).not.toContainText('Reset sandbox');
    await expect(settings.locator('#mc-settings-rename-input')).toHaveValue('Real Class');

    // Still no retired unlock CTA for real classes either.
    await expect(myClasses).not.toContainText('Unlock Week');
});

test('a teacher without a class is told how to make the first one, in their language', async ({ context, page }) => {
    await installFakeFirebase(context);
    await page.goto('/hub.html', { waitUntil: 'load' });
    const title = page.locator('#mc-detail-title'), pane = page.locator('#mc-v2-class-screen'), list = page.locator('#mc-class-list');
    await expect(title).toHaveText('Welcome');
    await expect(pane).toContainText('Create your first class');
    await expect(list).toContainText('Default Class');

    await page.locator('.mv-lang-switch [data-lang="el"]').click();
    await expect(title).toHaveText('Καλώς ήρθατε');
    await expect(pane).toContainText('Φτιάξτε την πρώτη σας τάξη');
    await expect(pane).toContainText('Πατήστε + Νέα τάξη.');
    await expect(list).toContainText('Δοκιμαστική τάξη');
    await expect(list).not.toContainText('Default Class');

    // The testing class, open, on each of its tabs.
    await page.evaluate(() => window.mcSelectClass('Default Class'));
    await expect(title.locator('.mc-class-label')).toHaveText('Δοκιμαστική τάξη');
    await expect(title.locator('.mc-week-badge')).toHaveText('Για δοκιμές');
    for (const tab of ['teams', 'session', 'grading', 'settings']) {
        await page.evaluate((t) => window.mcV2ShowTab(t), tab);
        await expect(page.locator('#mc-sub-' + tab)).toBeVisible();
        await expect(page.locator('#my-classes')).not.toContainText('Default Class');
    }

    // Another class cannot take its name, stored or shown.
    await page.evaluate(() => window.mcV2OpenCreateClassModal());
    const form = page.getByRole('form', { name: 'Νέα τάξη' }), name = form.locator('#mc-v2-new-name');
    for (const taken of ['Default Class', 'Δοκιμαστική τάξη']) {
        await name.fill(taken);
        await name.press('Enter');
        await expect(form).toContainText('Το όνομα ανήκει στη δοκιμαστική τάξη — διαλέξτε άλλο όνομα.');
        await name.fill('Β1');
        await name.press('Enter');
        await expect(form).toContainText('Διαλέξτε ειδικότητα.');
    }
    await page.evaluate(() => window.mcV2CloseCreateClassModal());

    // With a class of their own, the plain words are back.
    await page.evaluate(async () => {
        const classes = window.getClasses() || [];
        classes.push({ name: 'Β1 Ψύξη', week: 1, track: 'hvac' });
        await window.saveClasses(classes, classes.at(-1));
        window.mcSelectClass('Β1 Ψύξη');
    });
    await expect(title.locator('.mc-class-label')).toContainText('Β1 Ψύξη');
    await page.evaluate(() => window.AppState.setSelectedClass(null));
    await expect(title).toHaveText('Επιλέξτε μια τάξη για να ξεκινήσετε');
    await expect(pane).toContainText('Δεν έχει επιλεγεί τάξη');
});

// The per-class settings: "Information", "Discussion time before a team
// decision" and "Leaderboard scoring". Each saves to the class entry, never
// to the research pins, and each locks while the class has a research
// condition.
test('class settings: Information, deliberation time and leaderboard scoring save to the class and lock under a research condition', async ({ context, page }) => {
    await installFakeFirebase(context);
    await page.goto('/hub.html', { waitUntil: 'load' });
    await page.evaluate(async () => {
        window.gotoTab('my-classes');
        const classes = window.getClasses() || [];
        classes.push({ name: 'Open Class', week: 2, track: 'tourism' });
        await window.saveClasses(classes, classes.at(-1));
        // 20 s and a scoring preset stored before the pin: the locked rows
        // show what its students get, the study's 30 s and the Standard
        // weights, and the stored values are left alone.
        classes.push({ name: 'Pinned Class', week: 1, track: 'hvac', deliberationSeconds: 20,
            leaderboardWeights: 'collaboration' });
        await window.saveClasses(classes, classes.at(-1));
        const pins = window.getConditionAssignments() || {};
        pins['Pinned Class'] = { condition: 'AR_ASYMMETRIC', assignedAt: new Date().toISOString(), assignedBy: 'e2e' };
        localStorage.setItem('marsvet-condition-assignments', JSON.stringify(pins));
        window.mcSelectClass('Open Class');
        window.mcV2ShowTab('settings');
    });

    const settings = page.locator('#mc-sub-settings');
    await expect(settings).toContainText('Information');
    // 'Discussion time before a team decision' (plain words).
    await expect(settings).toContainText('Discussion time before a team decision');
    const info = settings.locator('#mc-settings-info');
    const delib = settings.locator('#mc-settings-deliberation');
    await expect(info).toHaveValue('role');
    await expect(delib).toHaveValue('30');

    await info.selectOption('shared');
    await expect(page.locator('#mc-settings-info-status')).toHaveText('Set to Shared information');
    await delib.selectOption('20');
    await expect(page.locator('#mc-settings-deliberation-status')).toHaveText('Set to 20 seconds');
    const weights = settings.locator('#mc-settings-weights');
    await expect(settings).toContainText('Leaderboard scoring');
    await expect(weights).toHaveValue('default');
    await expect(weights.locator('option:checked')).toHaveText('Standard (default)');
    await expect(settings).toContainText('Collaboration first: word count 25, turn balance 30, info sharing 30');
    await weights.selectOption('collaboration');
    await expect(page.locator('#mc-settings-weights-status')).toHaveText('Set to Collaboration first');
    const saved = await page.evaluate(() => ({
        cls: window.getClasses().find((c) => c.name === 'Open Class'),
        pin: (window.getConditionAssignments() || {})['Open Class'] || null,
    }));
    expect(saved.cls.infoMode).toBe('shared');
    expect(saved.cls.deliberationSeconds).toBe(20);
    expect(saved.cls.leaderboardWeights).toBe('collaboration');
    expect(saved.pin).toBeNull();

    // The class's Leaderboard pane says what it scores with.
    await page.evaluate(() => { window.gotoTab('analytics-hub'); window.ahSwitchSubtab('leaderboard'); });
    await expect(page.locator('#lb8-scoring')).toHaveText(
        'Scoring: Collaboration first (word count 25 · turn balance 30 · info sharing 30 · consensus +15)');
    await page.evaluate(() => { window.gotoTab('my-classes'); window.mcSelectClass('Open Class'); });

    // Back to Standard: the class record is again that of an untouched class.
    await weights.selectOption('default');
    await expect(page.locator('#mc-settings-weights-status')).toHaveText('Set to Standard');
    expect(await page.evaluate(
        () => 'leaderboardWeights' in window.getClasses().find((c) => c.name === 'Open Class'))).toBe(false);

    // Every control in the pane has an accessible name.
    for (const id of ['mc-settings-condition', 'mc-settings-week', 'mc-settings-info',
        'mc-settings-deliberation', 'mc-settings-weights', 'mc-settings-rename-input']) {
        await expect(settings.locator('#' + id)).toHaveAttribute('aria-label', /\S/);
    }

    await page.evaluate(() => { window.mcSelectClass('Pinned Class'); window.mcV2ShowTab('settings'); });
    await expect(info).toBeDisabled();
    await expect(delib).toBeDisabled();
    await expect(settings).toContainText('Set by the research condition above');
    await expect(delib).toHaveValue('30');
    await expect(settings).toContainText("while it is assigned, students use the study's 30 seconds");
    await expect(weights).toBeDisabled();
    await expect(weights).toHaveValue('default');
    await expect(settings).toContainText("while it is assigned, teams are scored with the study's standard weights");
    const pinned = await page.evaluate(() => window.getClasses().find((c) => c.name === 'Pinned Class'));
    expect(pinned.deliberationSeconds).toBe(20);
    expect(pinned.leaderboardWeights).toBe('collaboration');
    // Its Leaderboard pane scores with the Standard weights.
    await page.evaluate(() => { window.gotoTab('analytics-hub'); window.ahSwitchSubtab('leaderboard'); });
    await expect(page.locator('#lb8-scoring')).toHaveText(
        'Scoring: Standard (word count 35 · turn balance 25 · info sharing 25 · consensus +15)');
});
