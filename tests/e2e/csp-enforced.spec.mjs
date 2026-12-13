/**
 * The site under its own Content-Security-Policy.
 *
 * firebase.json enforces a script-src without 'unsafe-inline' (and a
 * worker-src): no inline script, no on…= handler and no worker the policy
 * does not name may run. The shared fixture (tests/fixtures.mjs) serves every
 * page a spec's context opens with both of the site's CSP headers, word for
 * word, and fails the test on any violation. This spec walks what a student
 * and a teacher do first on each page, so that every page is loaded and its
 * handlers are pressed under the policy at least once:
 *
 *   - every page loads with the policy, and the dispatcher that runs the
 *     markup's data-on-<event> handlers is on it;
 *   - the language switch of the login pages, a handler in the page's own
 *     markup, does its work;
 *   - the open demo's teacher hub opens its tabs and a class from the markup
 *     its controller writes;
 *   - the camera at a station locks onto its card (MindAR runs its tracker in
 *     a worker made from a blob: URL, which the policy must let in).
 *
 * The specs that launch a browser of their own (the camera specs among them)
 * run without the headers; the last case here is the camera under them.
 */
import { test, expect, enforceSiteCsp, assertNoCspViolations } from '../fixtures.mjs';
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderStationCardY4m, fakeCameraArgs } from './fixtures/fake-camera.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MANIFEST = JSON.parse(readFileSync(resolve(here, '..', '..', 'ar-app', 'assets', 'mind', 'manifest.json'), 'utf8'));

// Google's scripts (sign-in, reCAPTCHA) are not what is tested here: answer
// them empty, so a page does not wait on the network. Every other script is
// the site's own (vendor/ included), and loads under the policy for real.
test.beforeEach(async ({ context }) => {
    await context.route(/^https:\/\/(apis\.google\.com|www\.google\.com)\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

const PAGES = [
    '/', '/index.html', '/student-login.html', '/teacher-login.html', '/student-progress.html',
    '/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=navigator&lang=en',
    '/research-questionnaire.html', '/paper-survey.html', '/offline.html', '/demo.html', '/camera-demo.html',
    '/teacher-dashboard/', '/analytics/teacher-dashboard.html', '/hub.html', '/test-3d-cooler.html?preview=1',
];

for (const path of PAGES) {
    test(`${path} loads under the enforced policy`, async ({ page }) => {
        const response = await page.goto(path);
        const csp = response.headers()['content-security-policy'] || '';
        expect(csp, 'the page came with the site\'s policy').toMatch(/script-src 'self'/);
        expect(csp).not.toContain("'unsafe-inline'");
        await page.waitForLoadState('load');
        if (!path.startsWith('/test-3d-cooler')) {
            expect(await page.evaluate(() => !!(window.MVActions && window.MarsvetCspReport)),
                'the dispatcher and the CSP reporter loaded').toBe(true);
        }
        // The fixture fails the test on any violation the page reported.
    });
}

test('the login pages\' language switch runs from its data-on-click handler', async ({ page }) => {
    for (const path of ['/student-login.html', '/teacher-login.html']) {
        await page.goto(path);
        await page.locator('.mv-lang-opt[data-lang="el"]').first().click();
        await expect(page.locator('html')).toHaveAttribute('lang', 'el');
        await page.locator('.mv-lang-opt[data-lang="en"]').first().click();
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    }
});

test('the open demo\'s hub opens its tabs and a class from the handlers its controller writes', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    const classBtn = page.locator('.mc-class-btn').first();
    await expect(classBtn).toBeVisible({ timeout: 20_000 });
    // A tab of the page's own markup.
    await page.locator('.tab-nav .tab-btn[data-on-click*="\'content-library\'"]').click();
    await expect(page.locator('#content-library')).toBeVisible();
    await page.locator('.tab-nav .tab-btn[data-on-click*="\'my-classes\'"]').click();
    // A class button and a class tab, both written by js/pages/hub/controller.js.
    await classBtn.click();
    await page.locator('#mc-class-tabs [role="tab"][data-tab="session"]').click();
    await expect(page.locator('#mc-class-tabs [role="tab"][data-tab="session"]')).toHaveAttribute('aria-selected', 'true');
});

test('the camera locks onto a station card under the policy: MindAR\'s worker is let in', async ({ page, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'own Chromium launch; once is enough');
    test.setTimeout(90_000);
    const key = 'hvac-refrigeration-01_walk_in_cooler';
    await page.goto('/offline.html');
    const { file } = await renderStationCardY4m(page, MANIFEST.targets[key].art);
    const browser = await chromium.launch({ args: fakeCameraArgs(file) });
    try {
        const context = await browser.newContext({ baseURL, viewport: { width: 412, height: 860 } });
        const violations = await enforceSiteCsp(context, baseURL);
        await context.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = true; });
        const p = await context.newPage();
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=recorder&depth=off');
        await p.waitForFunction(() => {
            const s = window.CameraAR && window.CameraAR.state();
            return !!(s && (s.locked || s.fallback));
        }, null, { timeout: 30_000 });
        const st = await p.evaluate(() => window.CameraAR.state());
        expect(st.fallback, 'the camera did not fall back to the screen view').toBeNull();
        expect(st.locked).toBe(true);
        assertNoCspViolations(violations);
        expect(errors).toEqual([]);
    } finally {
        await browser.close();
    }
});
