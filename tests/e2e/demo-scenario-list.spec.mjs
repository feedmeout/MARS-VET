/**
 * The open demo's scenario list.
 *
 * The demo student's list was eight HVAC cards of about 60 words each,
 * 4,325 px on a phone, the training mission first ("45 min" against the
 * start page's "about 5 minutes"), "UNLOCKED" on every card, no Play button
 * and nothing for the hotel complaint the start page promises. Now the list
 * is by subject, the hotel complaint first ("Start here"), each card a
 * title, one line and Play, the training mission last.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net)\/|\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function openList(page) {
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.waitForURL(/\/index\.html/);
    await expect(page.locator('#role-select')).toBeVisible();
    await page.selectOption('#role-select', 'navigator');
    await page.click('#start-btn');
    await expect(page.locator('#scenario-list .scenario-card').first()).toBeVisible();
}

test('the demo list: the hotel complaint first, short cards with Play, by subject, training last (R7)', async ({ page }) => {
    await openList(page);
    const list = page.locator('#scenario-list');
    const cards = list.locator('.scenario-card');

    // "Start here": the hotel complaint the start page promises.
    const start = cards.first();
    await expect(start).toHaveAttribute('data-scenario-id', 'tourism-x1');
    await expect(start).toHaveClass(/demo-start/);
    await expect(start.locator('.scenario-eyebrow')).toContainText('Start here: a hotel complaint');
    await expect(start.locator('h3')).toHaveText('Four Out of Ten');
    await expect(start.locator('.scenario-line')).toHaveText('Answering an Online Review');
    await expect(start).toHaveAttribute('aria-label', /^Play: Four Out of Ten/);

    // By subject, the hotel complaint's subject first; the training mission once, last.
    await expect(list.locator('.scenario-list-header')).toHaveText(['Tourism & Hospitality', 'HVAC & Refrigeration', 'Training']);
    const ids = await cards.evaluateAll((cs) => cs.map((c) => c.getAttribute('data-scenario-id')));
    expect(ids.filter((id) => id === 'week0-ministry-01')).toHaveLength(1);
    expect(ids[ids.length - 1]).toBe('week0-ministry-01');
    expect(ids.filter((id) => id === 'tourism-x1'), 'the start card is not listed twice').toHaveLength(1);

    // Every card: a title, ONE line, a Play button; no "UNLOCKED", no "45 min".
    const shape = await cards.evaluateAll((cs) => cs.map((c) => {
        const line = c.querySelector('.scenario-line');
        const lh = line ? parseFloat(getComputedStyle(line).lineHeight) || 20 : 0;
        const play = c.querySelector('.scenario-play');
        const pr = play ? play.getBoundingClientRect() : null;
        return {
            id: c.getAttribute('data-scenario-id'),
            oneLine: !!line && line.getBoundingClientRect().height <= lh * 1.5,
            play: play ? play.textContent.trim() : null,
            playTall: pr ? pr.height >= 44 : false,
            words: c.innerText.split(/\s+/).filter(Boolean).length,
        };
    }));
    for (const c of shape) {
        expect(c.oneLine, c.id + ': one line').toBe(true);
        expect(c.play, c.id + ': Play').toMatch(/Play$/);
        expect(c.playTall, c.id + ': a 44 px target').toBe(true);
        expect(c.words, c.id + ': a short card').toBeLessThanOrEqual(16);
    }
    await expect(list.locator('.ms-unlock-seal')).toHaveCount(0);
    await expect(list).not.toContainText(/\b45 min\b|\b40 min\b/);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(height, 'was 4,325 px on a phone').toBeLessThan(2600);

    // Greek: one language on screen.
    await page.locator('#language-toggle-btn .mv-lang-opt[data-lang="el"]').click();
    await expect(start.locator('.scenario-eyebrow')).toContainText('Ξεκίνα εδώ: ένα παράπονο σε ξενοδοχείο');
    await expect(start.locator('.scenario-play')).toContainText('Παίξε');
    await expect(list).not.toContainText(/\bPlay\b|\bWeek\b|Start here/);
    await page.locator('#language-toggle-btn .mv-lang-opt[data-lang="en"]').click();
});

test('Play on the start card opens the hotel complaint in its own subject (R7)', async ({ page }) => {
    await openList(page);
    await page.locator('#scenario-list .scenario-card.demo-start').click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    const now = await page.evaluate(() => ({ id: window.app.currentScenario.id, spec: window.app.currentSpecialization }));
    expect(now).toEqual({ id: 'tourism-x1', spec: 'tourism' });
});
