/**
 * A browser that opened the demo before a fix keeps the old sample data in
 * the demo's own namespace (js/demo-storage.js, "demo-open:"). The seed
 * version wipes that namespace when it changes, so a returning visitor sees
 * the current demo; every key outside the namespace stays as it was.
 *
 * Unit tests pin the wipe rule (tests/unit/demo-storage-isolation.test.mjs);
 * this is the same rule end to end, through demo.html and the hub.
 */
import { test, expect } from '../fixtures.mjs';

test.skip(({ isMobile }) => isMobile, 'the store is the same at any width');

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net)\/|\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

test('an older demo kept in the browser is replaced by the current one; real keys are untouched', async ({ page, context }) => {
    await page.goto('/offline.html');
    await page.evaluate(() => {
        // What a visitor of an earlier build left behind.
        localStorage.setItem('demo-open:demo-seed-version', '2026-11-01');
        localStorage.setItem('demo-open:__fakefs', JSON.stringify({
            teams: { T002: { id: 'T002', name: 'Team 2', classId: 'C00', roster: [], members: [] } },
        }));
        localStorage.setItem('demo-open:marsvet-stale-key', 'old');
        // A real session's key beside it.
        localStorage.setItem('marsvet-classes', JSON.stringify([{ name: 'Real class', ownerUid: 'real-uid' }]));
    });

    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await expect(page.locator('.mc-class-btn', { hasText: 'HVAC' })).toBeVisible();

    // Inside the demo tab, localStorage is the demo's namespace.
    const seen = await page.evaluate(() => ({
        version: window.MARSVET_DEMO_STORAGE.SEED_VERSION,
        team2: (JSON.parse(localStorage.getItem('__fakefs') || '{}').teams || {}).T002,
        stale: localStorage.getItem('marsvet-stale-key'),
    }));
    expect(seen.team2 && seen.team2.name).toBe('Team Phoenix');
    expect(seen.team2.roster.length).toBe(4);
    expect(seen.stale).toBeNull();

    const other = await context.newPage();
    await other.goto('/offline.html');
    const real = await other.evaluate(() => ({
        version: localStorage.getItem('demo-open:demo-seed-version'),
        classes: localStorage.getItem('marsvet-classes'),
    }));
    expect(real.version).toBe(seen.version);
    expect(real.classes).toBe(JSON.stringify([{ name: 'Real class', ownerUid: 'real-uid' }]));
});
