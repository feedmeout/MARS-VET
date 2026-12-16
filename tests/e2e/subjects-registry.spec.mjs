/**
 * Subjects registry — end-to-end happy path (Phase 1 of the low-code
 * authoring model).
 *
 * Verifies the loop the registry exists for:
 *
 *   teacher creates a NEW subject in the hub
 *     → authors a story for it in the Content Editor wizard
 *     → publishes (customScenarios)
 *     → the STUDENT app lists the new subject in its picker
 *     → the published scenario renders and a location can be worked
 *       through to the writing task with the observation gate satisfied.
 *
 * Firebase is replaced with tests/e2e/fixtures/fake-firebase.js (an
 * in-page compat stub over localStorage) so the hub page and the student
 * page in the same browser context share one "Firestore". The real SDK
 * scripts (vendor/firebase/) are stubbed to empty responses.
 *
 * Also covers the offline contract: with Firebase unconfigured the student
 * picker still offers exactly the two built-ins.
 *
 * Run against a local static server:
 *   cd ar-app && python3 -m http.server 8123
 *   cd tests && BASE_URL=http://127.0.0.1:8123 npx playwright test e2e/subjects-registry --project=chromium
 */

import { test, expect, cameraSwitchOff } from '../fixtures.mjs';
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');

/** Route firebase-config.js → the fake; the vendored SDK scripts → empty. */
async function installFakeFirebase(context) {
    await context.route('**/firebase-config.js', (route) => route.fulfill({
        contentType: 'application/javascript',
        body: FAKE_FIREBASE,
    }));
    // The student page's login gate (Stage 3) redirects any visitor who did
    // not arrive through a login flow. It reads the REAL firebase-config.js to
    // decide, and the fixture replaces that file — so with the fake installed
    // index.html bounced straight to student-login.html and every script after
    // the gate (scenarios-*.js, subjects-registry.js, app.js) never ran. The
    // spec then timed out on a picker belonging to a page that was no longer
    // open. Setting the entry marker the gate looks for is what a real login
    // flow does, and it must be an init script so it lands BEFORE navigation.
    await context.addInitScript(() => {
        try { sessionStorage.setItem('marsvet-entered', '1'); } catch (e) {}
    });
    await context.route('**/vendor/firebase/**', (route) => route.fulfill({
        contentType: 'application/javascript',
        body: '/* stubbed by subjects-registry.spec */',
    }));
    // hub.html statically embeds the analytics dashboard iframe, whose
    // Chart.js CDN script can't load in the sandboxed runner — the iframe
    // then throws "Chart is not defined", polluting the page-error capture.
    // The dashboard isn't under test here; serve a blank page instead.
    await context.route('**/analytics/teacher-dashboard.html', (route) => route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>analytics stub</title>',
    }));
}

test.describe('subjects registry', () => {
    test('offline fallback: picker offers exactly the two built-ins without Firebase', async ({ page }) => {
        await page.route('**/firebase-config.js', (route) => route.fulfill({
            contentType: 'application/javascript',
            body: 'window.IS_FIREBASE_CONFIGURED = false; window.FIREBASE_CONFIG = {};',
        }));
        await page.goto('/index.html', { waitUntil: 'load' });
        // The app up and the registry's load done (the app redraws the picker on it).
        await page.waitForFunction(() => !!(window.app && window.SubjectsRegistry));
        await page.evaluate(() => window.SubjectsRegistry.load());

        const options = await page.$$eval('#specialization-select option', (els) =>
            els.map((o) => o.value).filter(Boolean));
        expect(options).toEqual(['hvac-refrigeration', 'tourism']);
    });

    test('full loop: create subject → author + publish scenario → student sees and works a location', async ({ baseURL }) => {
        test.setTimeout(120_000);
        // Own browser instance: the spec drives several multi-MB pages
        // through one context; isolating it keeps the worker's shared
        // browser stable for the rest of the suite.
        const ownBrowser = await chromium.launch();
        const context = await ownBrowser.newContext({
            viewport: { width: 1380, height: 950 },
            baseURL,
        });
        await installFakeFirebase(context);
        await cameraSwitchOff(context);   // the screen view, as the fixture's contexts
        try {

            // ── Teacher hub: create the subject ──────────────────────────────
            const hub = await context.newPage();
            const hubErrors = [];
            hub.on('pageerror', (e) => hubErrors.push(e.message.split('\n')[0]));
            hub.on('dialog', (d) => d.accept());
            await hub.goto('/hub.html', { waitUntil: 'load' });
            // Auth gate (fake teacher) → page becomes visible.
            await expect(hub.locator('html')).toBeVisible();
            await expect(hub.locator('button.tab-btn:has-text("Content Library")')).toBeVisible({ timeout: 15_000 });
            // The registry's first load over, so it cannot land on top of the save below.
            await hub.evaluate(() => window.SubjectsRegistry && window.SubjectsRegistry.load());

            // Content Library → Subjects subtab.
            await hub.click('button.tab-btn:has-text("Content Library")');
            await hub.click('button[data-cl-tab="subjects-manager"]');
            await expect(hub.locator('#subjects-list')).toBeVisible();
            // Built-ins render locked.
            await expect(hub.locator('#subjects-list')).toContainText('HVAC & Refrigeration');
            await expect(hub.locator('#subjects-list')).toContainText('Tourism & Hospitality');

            // Create "Automotive Service".
            await hub.click('#subject-new-btn');
            await hub.fill('#subject-name-en', 'Automotive Service');
            await hub.fill('#subject-name-el', 'Συντήρηση Αυτοκινήτων');
            // shortCode auto-suggests 'AS' from the two words; set explicitly.
            await hub.fill('#subject-short-code', 'AUTO');
            await hub.check('#subject-color-swatches input[value="#1F7A4D"]', { force: true });
            await hub.click('#subject-save-btn');
            await expect(hub.locator('#subjects-list')).toContainText('Automotive Service');

            const storedSubject = await hub.evaluate(() =>
                JSON.parse(localStorage.getItem('__fakefs') || '{}').subjects?.['subj-automotive-service']);
            expect(storedSubject).toBeTruthy();
            expect(storedSubject.shortCode).toBe('AUTO');
            expect(storedSubject.trackColor).toBe('#1F7A4D');
            expect(storedSubject.name.el).toBe('Συντήρηση Αυτοκινήτων');

            // ── Author a story for the new subject in the wizard ─────────────
            await hub.click('button[data-cl-tab="content-editor"]');
            await expect(hub.locator('#story-wizard')).toBeVisible();
            // The new subject must be offered by the wizard dropdown.
            await hub.selectOption('#story-specialization', 'subj-automotive-service');
            await hub.fill('#story-title', 'Brake Inspection Bay');

            // Step 3: fill the first scene card.
            await hub.evaluate(() => window.goToStep(3));
            const firstScene = hub.locator('#scenes-list .scene-card').first();
            await firstScene.locator('.scene-location').fill('Vehicle Lift');
            await firstScene.locator('.scene-description').fill('A sedan is raised on the lift with the front wheels removed.');
            await firstScene.locator('.scene-narrative').fill('The customer reports a grinding noise when braking. Inspect the brake assembly and document the worn components.');

            // Publish (accepts the success alert via the dialog handler).
            await hub.evaluate(() => {
                window.MARSVET_uuid = () => 'brake-inspection-bay';
                document.getElementById('scaffold-high').value = 'The worn component is ___.';
                return window.publishStory();
            });

            // Published docs are per-teacher copies: keyed
            // `${ownerUid}__${scenarioId}` and stamped with ownerUid so one
            // teacher's publish never clobbers another's (see hub.html
            // customScenarioDocId).
            const published = () => hub.evaluate(() =>
                JSON.parse(localStorage.getItem('__fakefs') || '{}')
                    .customScenarios?.['fake-teacher-uid__custom-brake-inspection-bay']);
            await expect.poll(published).toBeTruthy();
            const storedScenario = await published();
            expect(storedScenario.ownerUid).toBe('fake-teacher-uid');
            expect(storedScenario.specialization).toBe('subj-automotive-service');
            expect(storedScenario.locations).toHaveLength(1);
            expect(storedScenario.locations[0].name.en).toBe('Vehicle Lift');

            expect(hubErrors).toEqual([]);
            await hub.close(); // keep peak page count down (sandbox memory)

            // ── Student app: the new subject + scenario are live ─────────────
            const student = await context.newPage();
            const studentErrors = [];
            student.on('pageerror', (e) => studentErrors.push(e.message.split('\n')[0]));
            await student.goto('/index.html', { waitUntil: 'load' });
            await student.evaluate(() => {
                localStorage.setItem('marsvet_research_consent', JSON.stringify({
                    dataCollection: true, timestamp: new Date().toISOString(), version: '1.0',
                }));
                localStorage.setItem('marsvet-tour-done', '1');
                localStorage.removeItem('marsvet-condition'); // Teacher stories require a class outside the AR arms.
                // Custom-scenario overlays are scoped to the JOINED CLASS's
                // teacher (app.loadCustomScenarios filters ownerUid ==
                // link.teacherUid; no class link → built-ins only). Simulate
                // the student having joined the fake teacher's class. No sessionId
                // on purpose: session-resume.js then stays inert instead of
                // clearing the link when the classSessions doc is missing.
                localStorage.setItem('marsvet-active-class-session', JSON.stringify({
                    teacherUid: 'fake-teacher-uid', classCode: 'MARS-1234', className: 'E2E Class',
                }));
            });
            await student.reload({ waitUntil: 'load' });

            // Registry load is async — wait for the picker to include the
            // teacher-created subject.
            await student.waitForFunction(() =>
                [...document.querySelectorAll('#specialization-select option')]
                    .some((o) => o.value === 'subj-automotive-service'), null, { timeout: 10_000 });
            const optionLabel = await student.$eval(
                '#specialization-select option[value="subj-automotive-service"]',
                (o) => o.textContent);
            expect(optionLabel).toContain('Automotive Service');

            // Custom-scenario overlay created the SCENARIOS_DATA bucket.
            await student.waitForFunction(() =>
                window.SCENARIOS_DATA?.['subj-automotive-service']?.scenarios?.length === 1,
                null, { timeout: 10_000 });

            // Pick the subject and open the scenario list (bypassing team-code
            // verification, which is out of scope here — same approach as
            // tests/drive.mjs).
            await student.evaluate(() => {
                const app = window.app;
                app.currentSpecialization = 'subj-automotive-service';
                app.currentRole = 'navigator';
                app.teamCode = 'MARS-1234';
                app.showScreen('scenario-screen');
                app.loadScenarioList();
            });
            const list = student.locator('#scenario-list');
            await expect(list).toContainText('Brake Inspection Bay');
            // Card eyebrow shows the registry short code; the track dot carries
            // the registry color.
            await expect(list).toContainText('AUTO · Week 1');
            const dotColor = await list.locator('.dom-dot').first().evaluate((el) => el.style.background);
            expect(dotColor).toContain('rgb(31, 122, 77)'); // #1F7A4D

            // ── Work the location ────────────────────────────────────────────
            await student.evaluate(() => {
                const app = window.app;
                const scenario = window.SCENARIOS_DATA['subj-automotive-service'].scenarios[0];
                app.startScenario(scenario);
            });
            await expect(student.locator('#ar-screen')).toHaveClass(/active/);
            await expect(student.locator('#location-name')).toHaveText('Vehicle Lift');
            await expect(student.locator('#scenario-text')).toContainText('grinding noise');

            // No hotspots on a Phase-1 custom scenario → no required-observations
            // checklist renders and nothing gates the writing task. (ARHotspots
            // itself only loads on scene-viewer.html; index.html guards every
            // call, so its absence here IS the ungated state.)
            await student.evaluate(() => window.app.showWritingTask());
            await expect(student.locator('#writing-screen')).toHaveClass(/active/);
            await expect(student.locator('#mars-hotspot-panel')).toHaveCount(0);
            const submitGated = await student.evaluate(() =>
                document.getElementById('submit-writing-btn')?.classList.contains('hotspot-gated'));
            expect(submitGated).toBeFalsy();

            expect(studentErrors).toEqual([]);
        } finally {
            await ownBrowser.close();
        }
    });
});
