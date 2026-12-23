/**
 * Every page must still work when no third party is reachable.
 *
 * The spec is the check that would have caught the webfont freeze. Six pages
 * opened their <style> with a CSS @import of fonts.googleapis.com, which is
 * script-blocking — so a slow or blocked font host left them in readyState
 * "loading" for ever, with none of their own functions defined and every
 * control dead. There was no error and nothing on screen to suggest a font was
 * responsible. index.html happened to be immune only because it never imported
 * one.
 *
 * The unit tests pin the specific remedies (no @import, defer on the scanner
 * library). They cannot catch the NEXT third-party script someone adds to a
 * <head>, which is the actual recurring risk. The spec can: it blocks every
 * third-party origin the CSP allows and asserts each page still parses to
 * completion, stays visible, and offers something to press.
 *
 * Not hypothetical for MARS-VET. EU schools commonly block Google Fonts on
 * GDPR grounds, CDNs are blocked by content filters (so every script library
 * is self-hosted now, in vendor/, and the CSP names no CDN), and classroom
 * wifi is exactly where a third-party request stalls rather than failing fast
 * — the worst case, because a stalled request blocks for ever while a refused
 * one fails in milliseconds.
 *
 * Firebase is blocked here too. The app cannot FUNCTION without it, and is not
 * expected to — but it must still render and explain itself rather than
 * showing a blank page — the boot watchdog and the hub's auth-gate fix. The
 * SDK is served from this site now (vendor/firebase/), so a firewall no longer
 * blocks it on its own; its path is blocked and hung below beside the third
 * parties, which is what a stalled network does to it, and www.gstatic.com
 * stays in the lists for reCAPTCHA (App Check).
 */

import { test, expect } from '../fixtures.mjs';

// Not on the fake: the real SDK blocked, hung or answering is what the spec tests.

// The self-hosted Firebase SDK.
const FIREBASE_SDK = '**/vendor/firebase/**';

for (const [pageName, missing] of [['student', 'auth'], ['teacher', 'firestore']]) {
    test(`${pageName} sign-in explains an incomplete download without blaming the setup`, async ({ page }) => {
        await page.route('**/firebase-config.js', route => route.fulfill({
            contentType: 'application/javascript', body: 'window.IS_FIREBASE_CONFIGURED = true;',
        }));
        await page.route(`**/firebase-${missing}-compat.js`, route => route.abort());
        await page.goto('/' + pageName + '-login.html', { waitUntil: 'domcontentloaded' });
        await expect(page.getByText('Cannot reach the sign-in service', { exact: true })).toBeVisible();
        await expect(page.locator('body')).not.toContainText(/not configured/i);
    });
}

// REFUSED — fails in milliseconds, the friendly kind of outage.
const REFUSED = [
    FIREBASE_SDK,
    '**://www.gstatic.com/**',
    '**://www.google.com/**',
];

// HUNG — never answers at all, which is the case that actually froze pages
// and the one the spec exists for.
//
// Aborting the HUNG routes too would make the behavioural half of the spec useless:
// an aborted request RESOLVES (as an error) in milliseconds, so even a
// blocking @import completes almost immediately and the page loads fine.
// Reintroducing the bug would not fail the test. A
// firewall that DROPS packets — the normal school configuration — leaves the
// request pending for ever, and that is what turns a blocking @import into a
// permanent freeze. So the HUNG routes are left hanging deliberately: the
// handler never fulfils, aborts, or continues.
const HUNG = [
    '**://fonts.googleapis.com/**',
    '**://fonts.gstatic.com/**',
];

const PAGES = [
    ['student app', '/index.html'],
    ['teacher hub', '/hub.html'],
    ['AR scene viewer', '/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=navigator'],
    ['student progress', '/student-progress.html'],
    ['teacher dashboard', '/teacher-dashboard/index.html'],
    ['analytics dashboard', '/analytics/teacher-dashboard.html'],
    ['research questionnaire', '/research-questionnaire.html'],
    ['student login', '/student-login.html'],
    ['teacher login', '/teacher-login.html'],
    ['offline notice', '/offline.html'],
];

for (const [name, url] of PAGES) {
    test(`${name} survives a total third-party outage`, async ({ page }) => {
        for (const pattern of REFUSED) {
            await page.route(pattern, (route) => route.abort());
        }
        for (const pattern of HUNG) {
            // Intentionally never resolved — see the note on HUNG above.
            await page.route(pattern, () => {});
        }
        // `commit` deliberately, not `domcontentloaded` or `load`: a stylesheet
        // that never answers holds those events open for ever even when it is
        // NOT blocking, so waiting on them would time out on a healthy page.
        await page.goto(url, { waitUntil: 'commit' });

        // "interactive" is the real bar, and the exact line the bug crossed.
        //
        //   loading     — the parser is still blocked, so NO script has run and
        //                 none of the page's own functions exist. The state is the
        //                 freeze: measured at 12s+ with every control dead.
        //   interactive — the document is parsed and scripts have run. The page
        //                 works, whatever the hung request eventually does.
        //
        // Asserting "complete" instead would be wrong: the load event waits on
        // the pending font even though it no longer blocks anything, so a
        // correctly-fixed page never reaches it while the request hangs.
        await expect
            .poll(() => page.evaluate(() => document.readyState), { timeout: 25000 })
            .not.toBe('loading');

        // The hub hides the document while its auth gate runs and only
        // one branch put it back. A page that parses but stays invisible is
        // just as dead to a student.
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).visibility))
            .not.toBe('hidden');

        // Something must be readable, and something must be pressable —
        // otherwise the page "loaded" into a dead end.
        const { chars, controls } = await page.evaluate(() => ({
            chars: (document.body.innerText || '').trim().length,
            controls: Array.from(document.querySelectorAll('button, a[href], input, select'))
                .filter((el) => {
                    const r = el.getBoundingClientRect();
                    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
                }).length,
        }));
        expect(chars, 'the page must say something').toBeGreaterThan(30);
        expect(controls, 'the page must offer something to do').toBeGreaterThan(0);
    });
}

// ── the Firebase SDK HANGING, which is a different bar ───────────────────────
//
// The suite above ABORTS the SDK, and that is the friendly case: the request
// fails in milliseconds, the parser resumes, and the page reaches "interactive"
// like any other. It is also why the real problem hid here for so long.
//
// Firebase arrives as forty ordinary synchronous <script src> tags, none
// deferred. Hang them instead of refusing them — a firewall dropping packets,
// which is the ordinary school configuration, when they came from gstatic; a
// stalled connection to this site now that they are self-hosted — and the
// parser never resumes. Measured before the watchdog existed: nine of eleven pages stuck in
// readyState "loading", four of them rendering literally nothing (zero
// characters, zero controls) — the teacher hub, the AR scene viewer and both
// dashboards were blank white screens.
//
// So "interactive" is NOT the bar for the HUNG_ALL tests: it is unreachable while a
// blocking script hangs, and pretending otherwise would let the spec pass
// with the bug in place. The honest bar is the one the
// top of the file already states — the page must render and EXPLAIN ITSELF
// rather than show nothing. That is what is asserted.
const HUNG_ALL = [
    FIREBASE_SDK,
    '**://www.gstatic.com/**',
    '**://www.google.com/**',
    '**://fonts.googleapis.com/**',
    '**://fonts.gstatic.com/**',
];

for (const [name, url] of PAGES) {
    test(`${name} explains itself when the Firebase SDK HANGS`, async ({ page }) => {
        test.setTimeout(60_000);
        for (const pattern of HUNG_ALL) {
            await page.route(pattern, () => {});   // never resolved — see above
        }
        await page.goto(url, { waitUntil: 'commit' });

        // Either the page got itself parsed anyway (it has no blocking
        // third-party script — the offline notice and the demo entry are two
        // such pages), or the watchdog has to speak for it. Both are acceptable; a
        // blank screen is not.
        await expect
            .poll(async () => page.evaluate(() => {
                const w = document.getElementById('mv-boot-watchdog');
                return document.readyState !== 'loading' || !!w;
            }), { timeout: 30000 })
            .toBe(true);

        const state = await page.evaluate(() => {
            const w = document.getElementById('mv-boot-watchdog');
            const visible = (el) => {
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
            };
            const scope = w || document.body;
            return {
                parsed: document.readyState !== 'loading',
                panel: !!w,
                painted: w ? visible(w) : false,
                role: w ? w.getAttribute('role') : null,
                chars: (scope.innerText || '').trim().length,
                controls: Array.from(scope.querySelectorAll('button, a[href], input, select'))
                    .filter(visible).length,
            };
        });

        if (!state.parsed) {
            // The watchdog is carrying the page. It must be visible, announced,
            // and offer the retry — a panel nobody can see or act on is no
            // better than the blank screen.
            expect(state.panel, 'nothing explained the failure').toBe(true);
            expect(state.painted, 'the explanation is not visible').toBe(true);
            expect(state.role, 'a screen reader is never told').toBe('alert');
        }
        expect(state.chars, 'the page must say something').toBeGreaterThan(30);
        expect(state.controls, 'the page must offer something to do').toBeGreaterThan(0);
    });
}

// The counterpart to the block above, and the MORE IMPORTANT direction: a
// watchdog that shows up when nothing is wrong covers a working page. That is
// the failure an earlier watchdog had — it stood down on DOMContentLoaded,
// which waits for deferred scripts, so a hung deferred library left the panel
// sitting over a page that had recovered and worked perfectly.
//
// One test per page rather than one loop over all of them: each has to sit out
// the watchdog's whole grace period, and ten of those in series does not fit in
// any sensible timeout.
for (const [name, pageUrl] of PAGES) {
    test(`${name}: the watchdog stays out of the way on a healthy load`, async ({ page }) => {
        test.setTimeout(90_000);

    // The test needs a network that can actually REACH the third parties, and
    // some sandboxes cannot. Skipping loudly beats the alternatives: waiting on
    // domcontentloaded times out (the pending script holds it open), and
    // loosening the assertion until it passes everywhere would make it green in
    // exactly the environment where it has nothing to say.
    //
    // The probe has to run IN THE BROWSER. Asking page.request whether gstatic
    // is reachable answers a different question — Playwright's request context
    // has its own routing, and in such a sandbox it fetches gstatic happily while
    // the page context cannot, so the probe reported healthy and the test then
    // timed out waiting for a parse that was never coming. Loading a real page
    // and seeing whether it gets parsed measures the thing that matters.
        // A caught waitForFunction rather than expect.poll: a poll that times
        // out is RECORDED as a failure even when the exception is caught, so
        // using one to answer a question ("is the environment usable?") fails
        // the test instead of skipping it. That cost two runs to work out.
        const parsedWithin = (ms) => page.waitForFunction(() => document.readyState !== 'loading', null, { timeout: ms, polling: 400 })
            .then(() => true, () => false);

        const started = Date.now();
        await page.goto(pageUrl, { waitUntil: 'commit' });
        const grace = await page.evaluate(
            () => (window.MVBootWatchdog && window.MVBootWatchdog.graceMs) || 9000);

        // A sandbox that cannot reach the third parties has no healthy load to
        // observe. Skip loudly rather than assert something meaningless — and
        // the probe must run IN THE BROWSER: page.request has its own routing
        // and reports gstatic reachable here while the page context cannot load
        // it, which sent an earlier version of the test into a timeout.
        test.skip(!(await parsedWithin(25_000)),
            'this environment cannot load the third-party SDK in a page, so there '
            + 'is no healthy load to observe');

        // Sit out the REMAINDER of the grace period, measured from navigation —
        // not grace-on-top-of-however-long-parsing-took, which is what made the wait
        // impossible to fit in a timeout. A fixed wait on purpose: the panel
        // must not appear in it.
        const remaining = (started + grace + 1500) - Date.now();
        if (remaining > 0) await page.waitForTimeout(remaining);

        expect(await page.evaluate(() => !!document.getElementById('mv-boot-watchdog')),
            `the watchdog panel appeared on a healthy load of ${pageUrl}`).toBe(false);
    });
}

test('no page reintroduces a blocking webfont @import', async ({ page }) => {
    // Belt and braces alongside the unit test: the e2e check reads the SERVED
    // document, so it also covers anything a build step might inject.
    for (const [, url] of PAGES) {
        const res = await page.request.get(url);
        const html = await res.text();
        expect(html, `${url} must not @import a webfont — it blocks script execution`)
            .not.toMatch(/@import\s+url\(['"]https:\/\/fonts\.googleapis\.com/);
    }
});
