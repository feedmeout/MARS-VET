/**
 * Research mode turns on by itself for a teacher with a class in a research
 * arm, in a real browser.
 *
 * The hub's sign-in hydration can write the class pins before the rest of
 * hub.html has run. With the fake backend the pins arrived 32 ms in, the pins
 * listener found no check to call yet, and research mode stayed off for a
 * teacher whose class was pinned to AR + Asymmetric. The unit cases
 * (tests/unit/research-mode-armed-classes.test.mjs) lift the check; this spec
 * runs the page.
 *
 * Uses the fake-Firebase fixture (no emulator, nothing leaves the page).
 */
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'a desktop teacher surface');
});

async function openHub(context, page, assignments) {
    await context.route('**/firebase-config.js', (route) => route.fulfill({ contentType: 'application/javascript', body: FAKE_FIREBASE }));
    await context.route('https://www.gstatic.com/firebasejs/**', (route) => route.fulfill({
        contentType: 'application/javascript', body: '/* stubbed by research-mode-armed.spec */',
    }));
    await context.addInitScript((assignments) => {
        try {
            const store = JSON.parse(localStorage.getItem('__fakefs') || '{}');
            store.teacherConditions = { 'fake-teacher-uid': { ownerUid: 'fake-teacher-uid', assignments } };
            localStorage.setItem('__fakefs', JSON.stringify(store));
        } catch (e) { /* storage blocked: the asserts below say so */ }
    }, assignments);
    await page.goto('/hub.html');
}

test('a teacher with a class in a research arm sees research mode on the first load', async ({ page, context }) => {
    await openHub(context, page, { 'Class 1': { condition: 'AR_ASYMMETRIC', assignedAt: '2026-11-01T10:00:00Z' } });
    await expect(page.locator('body')).toHaveClass(/mv-research-mode/, { timeout: 10_000 });
    expect(await page.evaluate(() => localStorage.getItem('mvet-research-mode'))).toBe('1');
    // Decision 9: Data Collection shows in research mode.
    await expect(page.locator('#analytics-hub [data-ah-tab="data"]')).toHaveCount(1);
    expect(await page.evaluate(() => {
        const b = document.querySelector('#analytics-hub [data-ah-tab="data"]');
        return !!b && getComputedStyle(b).display !== 'none';
    })).toBe(true);
});

test('a teacher with no armed class keeps the ordinary view, without Data Collection', async ({ page, context }) => {
    await openHub(context, page, {});
    // A fixed wait on purpose: time for research mode to switch on, were it
    // going to. It must not.
    await page.waitForTimeout(2500);
    await expect(page.locator('body')).not.toHaveClass(/mv-research-mode/);
    expect(await page.evaluate(() => {
        const b = document.querySelector('#analytics-hub [data-ah-tab="data"]');
        return !!b && getComputedStyle(b).display !== 'none';
    })).toBe(false);
});
