/**
 * Accessibility audit using @axe-core/playwright.
 *
 * Runs axe-core against each entry-point page and asserts there are no
 * `critical` or `serious` violations. A11y matters for VET inclusion —
 * VET cohorts include learners with diverse needs and the app must be
 * navigable with assistive tech for the writing tasks and the AR scene
 * view, which is drawn on screen and audited here like any other page
 * (touch handling on real devices still needs a person to try it).
 *
 * Severity tolerance:
 *   - critical / serious — FAIL the build (must fix)
 *   - moderate / minor   — log as a warning
 *
 * No axe rule is disabled: every rule under the WCAG 2.x A/AA tags runs on
 * each audited page.
 *
 * The principal entry points (the manuscript: "Conformance with WCAG 2.1,
 * level AA, is enforced on the principal entry points by an automated audit
 * gate that blocks the production deployment on critical and serious
 * violations"): the student app, both sign-in pages, the teacher hub, the
 * AR scene view, the research questionnaire and the open demo's start page.
 * The deploy workflow promotes a build only after the Tests workflow passes
 * on main, and its e2e-smoke job runs the playwright suite, the audit
 * included.
 *
 * The AR scene view is audited as a student sees it: a built-in scene (the
 * HVAC walk-in cooler, station 1 of week 1) with its numbered rings and the
 * inspection findings band, in the settled frame a reduced-motion preference
 * resolves the overlay animation to (the frame the animated sequence ends on).
 */

import { test, expect, settled } from '../fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';

// The backend is the in-page fake, with nobody signed in, as on a student's
// device; the hub is audited as the fake's activated teacher sees it.
test.use({ fakeFirebase: { user: null } });

const PAGES_TO_AUDIT = [
    { path: '/' },
    { path: '/student-login.html' },
    { path: '/teacher-login.html' },
    { path: '/hub.html', teacher: true },
    {
        name: '/hub.html (scenario editor open)',
        path: '/hub.html', teacher: true,
        act: async (page) => {
            await page.locator('.tab-nav .tab-btn[data-on-click*="content-library"]').click();
            await page.locator('[data-cl-tab="content-editor"]').click();
            await page.locator('#btn-edit-story').click();
            await page.locator('#edit-scenario-select').selectOption({ index: 1 });
            await page.locator('#editor-panels').waitFor({ state: 'visible' });
        },
    },
    { path: '/analytics/teacher-dashboard.html', teacher: true },
    { path: '/teacher-dashboard/index.html', teacher: true },
    { path: '/paper-survey.html' },
    { path: '/student-progress.html' },
    { path: '/camera-demo.html' },
    {
        path: '/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=navigator&lang=en',
        reducedMotion: true,
        // The overlay has drawn its rings and the findings band is up.
        ready: '.arov-hotspot',
    },
    {
        // The same scene with a ring tapped: the Inspection Findings card
        // asks its two-option judgement.
        name: '/scene-viewer.html (a clue open in the findings card)',
        path: '/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=navigator&lang=en',
        reducedMotion: true,
        ready: '.arov-hotspot',
        act: async (page) => {
            await page.locator('.arov-hotspot').first().click();
            await page.locator('#fd-opts button').first().waitFor({ state: 'visible', timeout: 15000 });
        },
    },
    { path: '/research-questionnaire.html' },
    { path: '/demo.html' },
];

// The pages poll version.json, which CI's bump-version step writes and a plain
// checkout lacks. Without it the hub's build badge never shows, so a local run
// could not see what CI audits. A server
// that has none gets a stamp of the same shape; one that has it is unchanged.
test.beforeEach(async ({ page }) => {
    await page.route(/\/version\.json(\?|$)/, async (route) => {
        const response = await route.fetch().catch(() => null);
        if (response && response.ok()) return route.fulfill({ response });
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ v: '2026-12-02T20:29:00Z-0000000' }) });
    });
});

for (const { name, path, reducedMotion, ready, act, teacher } of PAGES_TO_AUDIT) test.describe(() => {
    if (teacher) test.use({ fakeFirebase: true });
    test(`a11y: ${name || path} has no critical or serious violations`, async ({ page }) => {
        if (reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto(path);

        // Audit the page once it has finished drawing: lazy UI in, fades done.
        await page.waitForLoadState('domcontentloaded');
        if (ready) await page.locator(ready).first().waitFor({ state: 'visible', timeout: 15000 });
        if (act) await act(page);
        await settled(page);

        const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
            .analyze();

        const blocking = results.violations.filter(
            (v) => v.impact === 'critical' || v.impact === 'serious'
        );

        if (blocking.length > 0) {
            const summary = blocking.map((v) =>
                `[${v.impact}] ${v.id} (${v.nodes.length} node${v.nodes.length === 1 ? '' : 's'}): ${v.help} — ${v.helpUrl}`
            ).join('\n  ');
            console.error(`\n  axe found ${blocking.length} blocking violation(s) on ${path}:\n  ${summary}\n`);
        }

        // Log moderate/minor for visibility but don't fail.
        const advisory = results.violations.filter(
            (v) => v.impact === 'moderate' || v.impact === 'minor'
        );
        if (advisory.length > 0) {
            const summary = advisory.map((v) =>
                `[${v.impact}] ${v.id} (${v.nodes.length}x)`
            ).join(', ');
            console.log(`  axe advisory on ${path}: ${summary}`);
        }

        expect(blocking, `blocking a11y violations on ${path}`).toEqual([]);
    });
});
