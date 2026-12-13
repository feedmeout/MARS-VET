/**
 * Nothing stands over the student app's pages on a phone.
 *
 * Walked in the open demo at 390 px: Team Setup, the scenario list, a
 * station, its writing page, the report sent, and the progress page. At
 * each, scrolled, nothing fixed or sticky is in sight (a short toast aside):
 * the language switch and the profile button sit in each screen's header or
 * top row, the phase notice under the header, the Submit bar right after
 * the form, the "Response sent · undo" strip right after the bar, and the
 * progress page's tabs in its flow. Pinned in the source by
 * tests/unit/one-layer-student-pages.test.mjs.
 */
import { test, expect } from '../fixtures.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net)\/|\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

/** What is fixed or sticky and in sight: nothing should be, but a toast. */
const floating = (page) => page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
        const cs = getComputedStyle(el);
        if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        if (el.closest('.mv-toast')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= innerHeight) continue;
        if (out.some((o) => o.el.contains(el))) continue;
        out.push({ el, name: (el.id ? '#' + el.id : '') + '.' + String(el.className).split(' ')[0] });
    }
    return out.map((o) => o.name);
});

async function enter(page) {
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.waitForURL(/\/index\.html/);
    await expect(page.locator('#role-select')).toBeVisible({ timeout: 20_000 });
}

test('Team Setup and the scenario list: the switch and the profile button scroll with the page', async ({ page }) => {
    await enter(page);
    const top = await page.evaluate(() => {
        const lang = document.getElementById('language-toggle-btn');
        const me = document.getElementById('landing-me-btn');
        const row = lang.closest('.screen-topbar');
        return { inRow: !!row && row === me.parentElement && !!row.closest('#landing-screen'),
            lang: getComputedStyle(lang).position, me: getComputedStyle(me).position,
            meLeftOfLang: me.getBoundingClientRect().right < lang.getBoundingClientRect().left };
    });
    expect(top.inRow, 'both in Team Setup\'s top row').toBe(true);
    expect([top.lang, top.me]).toEqual(['static', 'static']);
    expect(top.meLeftOfLang).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 150));
    expect(await floating(page)).toEqual([]);

    await page.selectOption('#role-select', 'navigator');
    await page.click('#start-btn');
    await expect(page.locator('#scenario-list .scenario-card').first()).toBeVisible();
    expect(await page.evaluate(() => !!document.getElementById('language-toggle-btn').closest('#scenario-screen [role="banner"]'))).toBe(true);
    // Scrolled: the first card's Play is what a finger on it meets.
    const play = page.locator('#scenario-list .scenario-card').first().locator('button, .scenario-play').first();
    await play.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 120));
    const hit = await play.evaluate((b) => {
        const r = b.getBoundingClientRect();
        const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!el && (el === b || b.contains(el));
    });
    expect(hit, 'nothing over the first Play').toBe(true);
    expect(await floating(page)).toEqual([]);
});

test('a station and its writing page: the notice under the header, the Submit bar after the form, the strip after the bar', async ({ page }) => {
    await enter(page);
    // The Recorder, who writes the report and sends it.
    await page.selectOption('#role-select', 'recorder');
    await page.click('#start-btn');
    await page.locator('#scenario-list .scenario-card[data-scenario-id="week0-ministry-01"]').click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await page.waitForFunction(() => !!(window.app && typeof window.app._showPhaseNotice === 'function'));

    // A phase notice: under the station's header, in the page.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => window.app._showPhaseNotice('About 30 seconds left in Individual Discovery. Next: Collaborative Sharing. Move on when your team is ready.', 0));
    const notice = await page.evaluate(() => {
        const n = document.getElementById('phase-notice');
        const h = document.querySelector('#ar-screen > [role="banner"]');
        return { follows: n.previousElementSibling === h, position: getComputedStyle(n).position, below: n.getBoundingClientRect().top >= h.getBoundingClientRect().bottom - 1 };
    });
    expect(notice).toEqual({ follows: true, position: 'static', below: true });
    await page.evaluate(() => window.scrollTo(0, 900));
    expect(await floating(page)).toEqual([]);
    await page.evaluate(() => window.app._hidePhaseNotice());

    // The writing page, scrolled to the middle of the form: nothing over it.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('#writing-task-btn');
    await expect(page.locator('#writing-screen')).toHaveClass(/active/);
    await page.evaluate(() => window.scrollTo(0, 600));
    expect(await floating(page)).toEqual([]);
    const bar = await page.evaluate(() => {
        const b = document.getElementById('writing-actions');
        return { position: getComputedStyle(b).position, afterForm: b.previousElementSibling && b.previousElementSibling.classList.contains('writing-area') };
    });
    expect(bar).toEqual({ position: 'static', afterForm: true });

    // Sent: the strip right after the bar, ahead of the feedback, in sight.
    await page.locator('#structured-response input.template-field').nth(2).fill('4');
    await page.locator('#writing-actions').scrollIntoViewIfNeeded();
    await page.click('#submit-btn');
    await page.locator('[data-ms-submit]').click();
    const strip = page.locator('.ms-review-undo');
    await expect(strip).toBeVisible();
    expect(await strip.evaluate((s) => ({
        afterBar: s.previousElementSibling && s.previousElementSibling.id === 'writing-actions',
        beforeFeedback: s.nextElementSibling && s.nextElementSibling.id === 'feedback-section',
        position: getComputedStyle(s).position,
    }))).toEqual({ afterBar: true, beforeFeedback: true, position: 'relative' });
    await expect(page.locator('#continue-btn, #feedback-section .primary-btn').first()).toBeVisible();
    // The smooth scroll to the feedback, come to rest: the same offset five frames running.
    await page.evaluate(() => new Promise((done) => {
        let y = scrollY, same = 0;
        const tick = () => { if (scrollY === y) same++; else { same = 0; y = scrollY; } if (same >= 5) done(); else requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
    }));
    await expect(strip).toBeInViewport();
    expect(await floating(page)).toEqual([]);
});

test('the other screens mount the switch in their top row, and the progress page\'s tabs stay in the page', async ({ page }) => {
    await enter(page);
    for (const id of ['consent-screen', 'waiting-room-screen', 'completion-screen']) {
        const r = await page.evaluate((sid) => {
            window.app.showScreen(sid);
            const lang = document.getElementById('language-toggle-btn');
            const row = lang.closest('.screen-topbar');
            return { inRow: !!row && !!row.closest('#' + sid), position: getComputedStyle(lang).position };
        }, id);
        expect(r, id).toEqual({ inRow: true, position: 'static' });
    }
    await page.goto('/student-progress.html');
    await expect(page.locator('.tabs').first()).toBeVisible({ timeout: 20_000 });
    expect(await page.locator('.tabs').first().evaluate((t) => getComputedStyle(t).position)).toBe('static');
    await page.evaluate(() => window.scrollTo(0, 600));
    expect(await floating(page)).toEqual([]);
});
