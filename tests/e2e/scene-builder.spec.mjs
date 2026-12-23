/**
 * Scene Builder — end-to-end happy path (Phase 2 of the low-code
 * authoring model).
 *
 * The loop under test:
 *
 *   teacher uploads a workplace photo in the hub's Scene Builder
 *     → places numbered hotspots (one for all roles + one navigator-only,
 *       with a role-exclusive key detail for the recorder)
 *     → saves: customScenes doc + scenario-location wiring
 *       (content.hotspots in the built-in schema + narrativePerspectives
 *       key detail)
 *     → STUDENT scene-viewer renders the photo with the dots,
 *       role-gates them in the asymmetric condition, logs taps, and
 *       reaches "All observations complete! Tap Next →"
 *     → the printed set's case carries the scene image and its points, and
 *       the role-gated point + key detail are on that role's card.
 *
 * Uses the same fake-Firebase fixture as subjects-registry.spec.mjs; the
 * subject + scenario are seeded directly into the fake store (the wizard
 * publish path is covered by the Phase 1 spec).
 */

import { test, expect, cameraSwitchOff } from '../fixtures.mjs';
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');

// customScenes doc ids are OWNER-KEYED. scenarioId and locationId are
// shipped constants shared by every teacher, so the old `cs__<scenario>__<loc>`
// was a GLOBAL key: two teachers authoring a scene for the same built-in
// location resolved to one document, and the Scene Builder writes it with a
// full .set() — one publish silently replaced the other's image, hotspots and
// role gating, and one unpublish deleted it for both. The scenario doc saved
// beside it (`${uid}__${scenarioId}`) had been owner-keyed all along.
//
// Derived here rather than written out per assertion: the uid is the fake
// fixture's signed-in teacher (fake-firebase.js FAKE_USER), which is also the
// teacherUid seeded into marsvet-active-class-session below — so the student
// pages resolve the SAME owner and the round trip is a real test of the
// scoping, not of a hard-coded string.
const OWNER_UID = 'fake-teacher-uid';
const SCENE_ID = `cs__${OWNER_UID}__custom-brake-inspection-bay__loc_1`;
const LEGACY_SCENE_ID = 'cs__custom-brake-inspection-bay__loc_1';

// 4×4 red PNG — enough for the canvas downscaler to produce a JPEG data-URL.
const TINY_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFUlEQVR4nGP8z8DwnwEJ' +
    'MDEgAdwcAEbZAg2eFDhjAAAAAElFTkSuQmCC', 'base64');

const SUBJECT = {
    name: { en: 'Automotive Service', el: 'Συντήρηση Αυτοκινήτων' },
    shortCode: 'AUTO',
    trackColor: '#1F7A4D',
    createdBy: 'fake-teacher-uid',
    active: true,
    builtin: false,
};

const SCENARIO = {
    id: 'custom-brake-inspection-bay',
    specialization: 'subj-automotive-service',
    week: 1,
    sector: 'Automotive Service',
    name: { en: 'Brake Inspection Bay', el: 'Σταθμός Ελέγχου Φρένων' },
    description: { en: 'Diagnose a brake fault.', el: 'Διάγνωση βλάβης φρένων.' },
    estimatedDuration: 20,
    groupSize: { min: 3, max: 4 },
    locations: [{
        id: 'loc_1',
        order: 1,
        name: { en: 'Vehicle Lift', el: 'Ανυψωτήρας Οχήματος' },
        content: {
            introduction: { en: 'A sedan is raised on the lift.', el: 'Ένα όχημα είναι ανυψωμένο.' },
            scenario: { en: 'The customer reports a grinding noise when braking.', el: 'Ο πελάτης αναφέρει θόρυβο στο φρενάρισμα.' },
            vocabulary: [],
        },
        writingTask: null,
        arObjects: [],
    }],
};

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
        body: '/* stubbed by scene-builder.spec */',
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

/** The hub past its sign-in gate, its tabs shown. */
const hubUp = (hub) => expect(hub.locator('button.tab-btn:has-text("Content Library")')).toBeVisible({ timeout: 15_000 });

/** The hub up, the seeded scenario overlaid onto its scenarios (hub boot does it). */
async function seeded(hub) {
    await hubUp(hub);
    await hub.waitForFunction((id) => typeof SCENARIOS_DATA !== 'undefined'
        && Object.values(SCENARIOS_DATA).some((s) => ((s && s.scenarios) || []).some((x) => x && x.id === id)), SCENARIO.id, { timeout: 15_000 });
}

/** Seed subject + scenario into the fake store, then reload so boot overlays them. */
async function seedStore(page) {
    await page.evaluate(({ subject, scenario }) => {
        const store = JSON.parse(localStorage.getItem('__fakefs') || '{}');
        store.subjects = store.subjects || {};
        store.subjects['subj-automotive-service'] = subject;
        // Custom scenarios are per-teacher copies: docs are keyed
        // `${ownerUid}__${scenarioId}` and stamped with ownerUid, and every
        // overlay (hub boot, student app, scene-viewer) filters on that
        // ownerUid — an unstamped doc is invisible everywhere.
        store.customScenarios = store.customScenarios || {};
        store.customScenarios[`fake-teacher-uid__${scenario.id}`] =
            { ...scenario, ownerUid: 'fake-teacher-uid' };
        localStorage.setItem('__fakefs', JSON.stringify(store));
        // The student-side overlays scope to the JOINED CLASS's teacher
        // (link.teacherUid); simulate the student having joined the fake
        // teacher's class. No sessionId on purpose: session-resume.js then
        // stays inert instead of clearing the link when the classSessions
        // doc is missing. localStorage is context-wide, so the student
        // pages opened later inherit it.
        localStorage.setItem('marsvet-active-class-session', JSON.stringify({
            teacherUid: 'fake-teacher-uid', classCode: 'MARS-1234', className: 'E2E Class',
        }));
    }, { subject: SUBJECT, scenario: SCENARIO });
    await page.reload({ waitUntil: 'load' });
}

test.describe('scene builder', () => {
    test('full loop: author scene → role-gated student scene → print kit parity', async ({ baseURL }) => {
        test.setTimeout(180_000);
        // Own browser instance: the spec drives several multi-MB pages
        // through one context; isolating it keeps the worker's shared
        // browser stable for the rest of the suite.
        const ownBrowser = await chromium.launch();
        const context = await ownBrowser.newContext({
            viewport: { width: 1380, height: 1000 },
            baseURL,
        });
        await installFakeFirebase(context);
        await cameraSwitchOff(context);   // the screen view, as the fixture's contexts
        try {

            // ── Hub: author the scene ────────────────────────────────────────
            const hub = await context.newPage();
            const hubErrors = [];
            hub.on('pageerror', (e) => hubErrors.push(e.message.split('\n')[0]));
            hub.on('dialog', (d) => d.accept());
            await hub.goto('/hub.html', { waitUntil: 'load' });
            await hubUp(hub);
            await seedStore(hub);
            await seeded(hub);

            await hub.click('button.tab-btn:has-text("Content Library")');
            await hub.click('button[data-cl-tab="scene-builder"]');
            await expect(hub.locator('#sb-scenario-select')).toBeVisible();

            // The seeded custom scenario is offered (hub overlay ran at boot).
            await hub.selectOption('#sb-scenario-select', 'custom-brake-inspection-bay');
            await hub.selectOption('#sb-location-select', 'loc_1');

            // Upload → downscaled JPEG data-URL appears in the editor.
            await hub.setInputFiles('#sb-image-input', {
                name: 'bay.png', mimeType: 'image/png', buffer: TINY_PNG,
            });
            await expect(hub.locator('#sb-editor')).toBeVisible();
            await expect(hub.locator('#sb-canvas-img')).toHaveAttribute('src', /^data:image\/jpeg/);

            // Place hotspot 1 (all roles) and hotspot 2 (navigator-only), on the
            // picture: it is square, in the middle of the 800 x 500 frame.
            const canvas = hub.locator('#sb-canvas');
            await canvas.click({ position: { x: 300, y: 200 } });
            await expect(hub.locator('#sb-canvas .scene-hotspot')).toHaveCount(1);
            await canvas.click({ position: { x: 600, y: 350 } });
            await expect(hub.locator('#sb-canvas .scene-hotspot')).toHaveCount(2);

            // Hotspot 1: bilingual fields + key detail for the recorder. The
            // key-detail fields sit in a collapsed <details> — open it first.
            await hub.fill('#sb-hs-1-label-en', 'Brake disc');
            await hub.fill('#sb-hs-1-label-el', 'Δίσκος φρένου');
            await hub.fill('#sb-hs-1-obs-en', 'Check the disc surface for grooves.');
            await hub.fill('#sb-hs-1-obs-el', 'Έλεγξε την επιφάνεια του δίσκου για αυλακώσεις.');
            await hub.locator('#sb-hs-1 summary:has-text("Role-exclusive")').click();
            await hub.fill('#sb-hs-1-kd-en', 'Minimum disc thickness is 22 mm.');
            await hub.fill('#sb-hs-1-kd-el', 'Ελάχιστο πάχος δίσκου 22 χιλ.');
            await hub.selectOption('#sb-hs-1-kd-role', 'recorder');

            // Hotspot 2: navigator-only.
            await hub.fill('#sb-hs-2-label-en', 'Hydraulic line');
            await hub.fill('#sb-hs-2-label-el', 'Υδραυλικός σωλήνας');
            await hub.fill('#sb-hs-2-obs-en', 'Trace the line for leaks.');
            await hub.fill('#sb-hs-2-obs-el', 'Ακολούθησε τον σωλήνα για διαρροές.');
            await hub.selectOption('#sb-hs-2-roles', 'navigator');

            // Live preview renders through the student component; the navigator
            // sees both dots, the recorder only one.
            await hub.selectOption('#sb-preview-role', 'recorder');
            await expect(hub.locator('#sb-preview .scene-hotspot')).toHaveCount(1);
            await hub.selectOption('#sb-preview-role', 'navigator');
            await expect(hub.locator('#sb-preview .scene-hotspot')).toHaveCount(2);

            await hub.click('button:has-text("Save & publish scene")');
            await expect(hub.locator('#sb-status')).toContainText(/published/i, { timeout: 10_000 });

            // Persisted shape: scene doc + scenario wiring.
            const stored = await hub.evaluate(([sceneId, legacyId]) => {
                const store = JSON.parse(localStorage.getItem('__fakefs') || '{}');
                return {
                    scene: store.customScenes?.[sceneId],
                    // Nothing may be written under the pre-fix global id.
                    legacyScene: store.customScenes?.[legacyId],
                    sceneKeys: Object.keys(store.customScenes || {}),
                    // Scenario wiring saves to the teacher's own copy
                    // (`${ownerUid}__${scenarioId}`, see customScenarioDocId).
                    scenario: store.customScenarios?.['fake-teacher-uid__custom-brake-inspection-bay'],
                };
            }, [SCENE_ID, LEGACY_SCENE_ID]);
            expect(stored.scene).toBeTruthy();
            // The publish is scoped to its author: another teacher authoring
            // the same built-in location gets their own document, not the author's.
            expect(stored.legacyScene).toBeUndefined();
            expect(stored.sceneKeys).toEqual([SCENE_ID]);
            expect(stored.scene.image).toMatch(/^data:image\/jpeg/);
            expect(stored.scene.hotspots).toHaveLength(2);
            const loc = stored.scenario.locations[0];
            expect(loc.customSceneId).toBe(SCENE_ID);
            expect(loc.content.hotspots).toHaveLength(2);
            // Hotspot ids are derived from the scene doc id, so they carry the
            // owner too — which is what keeps two teachers' hotspot streams from
            // colliding in the observation analytics.
            expect(loc.content.hotspots[0].id).toBe(`${SCENE_ID}__h1`);
            expect(loc.content.hotspots[1].roleVisibility).toEqual(['navigator']);
            expect(loc.content.narrativePerspectives.recorder.keyDetail.en).toContain('22 mm');

            expect(hubErrors).toEqual([]);

            // ── Student: navigator sees both dots, taps to completion ───────
            const nav = await context.newPage();
            const navErrors = [];
            nav.on('pageerror', (e) => navErrors.push(e.message.split('\n')[0]));
            await nav.goto('/scene-viewer.html?scenario=custom-brake-inspection-bay&location=0&role=navigator&condition=AR_ASYM',
                { waitUntil: 'load' });
            // Custom scene image resolves asynchronously from the scene doc.
            await expect(nav.locator('#scene-image')).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 10_000 });
            const navDots = nav.locator('.scene-hotspot[data-hotspot-id]:visible');
            await expect(navDots).toHaveCount(2);

            await navDots.nth(0).click();
            await expect(nav.locator('#obs-count')).toContainText('1/2');
            await navDots.nth(1).click();
            await expect(nav.locator('#obs-count')).toContainText('2/2');
            await expect(nav.locator('#obs-count')).toHaveClass(/complete/);
            expect(navErrors).toEqual([]);
            await nav.close(); // keep peak page count down (sandbox memory)

            // ── Student: recorder is gated to the all-roles dot only ────────
            // Real students are on separate devices; the test context shares
            // localStorage with the navigator page, whose taps persist per
            // location (mvet:tapped:*). Clear them so the recorder starts fresh
            // instead of toggling the navigator's restored marks off.
            const rec = await context.newPage();
            await rec.goto('/scene-viewer.html?scenario=custom-brake-inspection-bay&location=0&role=recorder&condition=AR_ASYM',
                { waitUntil: 'load' });
            await rec.evaluate(() => {
                Object.keys(localStorage)
                    .filter((k) => k.startsWith('mvet:tapped:'))
                    .forEach((k) => localStorage.removeItem(k));
            });
            await rec.reload({ waitUntil: 'load' });
            await expect(rec.locator('#scene-image')).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 10_000 });
            await expect(rec.locator('.scene-hotspot[data-hotspot-id]:visible')).toHaveCount(1);
            await rec.locator('.scene-hotspot[data-hotspot-id]:visible').click();
            await expect(rec.locator('#obs-count')).toContainText('1/1');
            await expect(rec.locator('#obs-count')).toHaveClass(/complete/);
            await rec.close();

            // ── Student: index.html intro falls back to the custom scene ────
            const student = await context.newPage();
            await student.goto('/index.html', { waitUntil: 'load' });
            await student.evaluate(() => {
                localStorage.setItem('marsvet_research_consent', JSON.stringify({
                    dataCollection: true, timestamp: new Date().toISOString(), version: '1.0',
                }));
                localStorage.setItem('marsvet-tour-done', '1');
                localStorage.removeItem('marsvet-condition'); // Teacher stories require a class outside the AR arms.
            });
            await student.reload({ waitUntil: 'load' });
            await student.waitForFunction(() =>
                window.SCENARIOS_DATA?.['subj-automotive-service']?.scenarios?.length === 1,
                null, { timeout: 10_000 });
            await student.evaluate(() => {
                const app = window.app;
                app.currentSpecialization = 'subj-automotive-service';
                app.currentRole = 'navigator';
                app.startScenario(window.SCENARIOS_DATA['subj-automotive-service'].scenarios[0]);
            });
            await expect(student.locator('#scene-illustration-host .scene-frame img'))
                .toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 10_000 });
            await student.close();

            // ── The printed set keeps the separation ───────────────────────
            // The case, which the whole team reads: the photo with every dot
            // and the all-roles point's meaning. The role-gated point's
            // meaning ONLY on the card of the role that sees it.
            await hub.click('button[data-cl-tab="instructional-materials"]');
            await hub.click('button:has-text("Physical Cards")');
            await hub.evaluate(() => {
                const select = document.getElementById('cards-scenario-select');
                const opt = [...select.options].find((o) => o.textContent.includes('Brake Inspection Bay'));
                select.value = opt.value;
            });
            await hub.evaluate(() => window.generateCaseMats());
            const cards = hub.locator('#physical-cards-output');
            await expect(cards.locator('.cm-scene img')).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 10_000 });
            await expect(cards.locator('.cm-scene-dot')).toHaveCount(2);
            const caseSide = cards.locator('.cm-sheet[data-cm="case"]');
            await expect(caseSide).toContainText('Brake disc');
            await expect(caseSide).not.toContainText('Hydraulic line');
            await expect(caseSide.locator('.cm-ev')).toHaveCount(2);
            const holders = (text) => cards.locator('.cm-card', { hasText: text }).evaluateAll((c) => [...new Set(c.map((x) => x.dataset.role))]);
            expect(await holders('Hydraulic line')).toEqual(['navigator']);
            expect(await holders('22 mm')).toEqual(['recorder']);
        } finally {
            await ownBrowser.close();
        }
    });

    // ── A point stands on the same part of the photo everywhere ─────────────
    // The photo has a red square at 80 % across and 20 % down; the teacher
    // clicks on it. Every page must show the dot on the square: the builder,
    // its preview, the station page, the AR view (wide and on a phone) and the
    // printed kit, also for a scene saved when the numbers were percent of the
    // builder's 800 x 500 frame.
    for (const [held, W, H] of [['sideways', 1200, 900], ['upright', 900, 1200]]) {
        test(`a point stays where the teacher put it on a photo taken ${held}`, async ({ baseURL }) => {
            test.setTimeout(120_000);
            const ownBrowser = await chromium.launch();
            const context = await ownBrowser.newContext({ viewport: { width: 1380, height: 1000 }, baseURL });
            await installFakeFirebase(context);
            await cameraSwitchOff(context);
            /** The dot's centre in percent of the picture as it is drawn; `fit`: whole, in a box of another shape, 'top' or in the middle. */
            const place = (page, img, dot, fit) => page.evaluate(([img, dot, fit]) => {
                const i = document.querySelector(img), b = i.getBoundingClientRect(), d = document.querySelector(dot).getBoundingClientRect(), shape = i.naturalWidth / i.naturalHeight;
                const w = fit ? Math.min(b.width, b.height * shape) : b.width, h = fit ? w / shape : b.height;
                const left = b.left + (b.width - w) / 2, top = b.top + (fit === 'top' ? 0 : (b.height - h) / 2);
                return { x: (d.left + d.width / 2 - left) / w * 100, y: (d.top + d.height / 2 - top) / h * 100, stretched: w / h / shape };
            }, [img, dot, fit]);
            const onTheSquare = async (what, page, img, dot, fit) => {
                await expect(page.locator(dot).first(), what).toBeVisible({ timeout: 10_000 });
                await expect.poll(() => page.locator(img).first().evaluate((i) => i.naturalWidth), what).toBeGreaterThan(0);
                // A dot glides to its place when the photo comes in.
                await expect(async () => {
                    const p = await place(page, img, dot, fit);
                    expect(Math.abs(p.x - 80), `${what}: ${JSON.stringify(p)}`).toBeLessThan(1);
                    expect(Math.abs(p.y - 20), `${what}: ${JSON.stringify(p)}`).toBeLessThan(1);
                    expect(Math.abs(p.stretched - 1), `${what}, the photo's shape: ${JSON.stringify(p)}`).toBeLessThan(0.02);
                }).toPass({ timeout: 5_000 });
            };
            const student = async (what) => {
                const view = await context.newPage();
                for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
                    await view.setViewportSize(size);
                    await view.goto('/scene-viewer.html?scenario=custom-brake-inspection-bay&location=0&role=navigator&condition=AR_ASYM', { waitUntil: 'load' });
                    await expect(view.locator('#scene-image')).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 10_000 });
                    await onTheSquare(`${what}, ${size.width} px`, view, '#scene-image', '.scene-hotspot[data-hotspot-id]', 'top');
                }
                await view.close();
            };
            try {
                const hub = await context.newPage();
                await hub.goto('/hub.html', { waitUntil: 'load' });
                await hubUp(hub);
                await seedStore(hub);
                await seeded(hub);
                const open = async () => {
                    await hub.click('button.tab-btn:has-text("Content Library")');
                    await hub.click('button[data-cl-tab="scene-builder"]');
                    await hub.selectOption('#sb-scenario-select', 'custom-brake-inspection-bay');
                    await hub.selectOption('#sb-location-select', 'loc_1');
                };
                await open();
                const photo = await hub.evaluate(([w, h]) => {
                    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d');
                    g.fillStyle = '#CBD5DD'; g.fillRect(0, 0, w, h); g.fillStyle = '#C0201A'; g.fillRect(w * 0.8 - 30, h * 0.2 - 30, 60, 60);
                    return c.toDataURL('image/png').split(',')[1];
                }, [W, H]);
                await hub.setInputFiles('#sb-image-input', { name: 'bay.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
                await expect(hub.locator('#sb-canvas-img')).toHaveAttribute('src', /^data:image\/jpeg/);
                await hub.locator('#sb-canvas').scrollIntoViewIfNeeded();

                // Beside the picture, where the frame has a bar, nothing is put.
                await hub.locator('#sb-canvas').click({ position: { x: 12, y: 200 } });
                await expect(hub.locator('#sb-canvas .scene-hotspot')).toHaveCount(0);
                const square = await hub.locator('#sb-canvas-img').evaluate((i) => {
                    const b = i.getBoundingClientRect(), shape = i.naturalWidth / i.naturalHeight, w = Math.min(b.width, b.height * shape), h = w / shape;
                    return { x: b.left + (b.width - w) / 2 + w * 0.8, y: b.top + (b.height - h) / 2 + h * 0.2 };
                });
                await hub.mouse.click(square.x, square.y);
                for (const [field, text] of [['label-en', 'Red square'], ['label-el', 'Κόκκινο τετράγωνο'], ['obs-en', 'Look at it.'], ['obs-el', 'Παρατήρησέ το.']]) await hub.fill(`#sb-hs-1-${field}`, text);
                await onTheSquare('the builder', hub, '#sb-canvas-img', '#sb-canvas .scene-hotspot', 'middle');
                await onTheSquare('its preview', hub, '#sb-preview img', '#sb-preview .scene-hotspot');
                await hub.click('button:has-text("Save & publish scene")');
                await expect(hub.locator('#sb-status')).toContainText(/published/i, { timeout: 10_000 });
                await student('the AR view');

                // The station page, on a phone.
                const page = await context.newPage();
                await page.setViewportSize({ width: 390, height: 844 });
                await page.goto('/index.html', { waitUntil: 'load' });
                await page.evaluate(() => {
                    localStorage.setItem('marsvet_research_consent', JSON.stringify({ dataCollection: true, timestamp: new Date().toISOString(), version: '1.0' }));
                    localStorage.setItem('marsvet-tour-done', '1');
                    localStorage.removeItem('marsvet-condition');
                });
                await page.reload({ waitUntil: 'load' });
                await page.waitForFunction(() => window.SCENARIOS_DATA?.['subj-automotive-service']?.scenarios?.length === 1, null, { timeout: 10_000 });
                await page.evaluate(() => {
                    Object.assign(window.app, { currentSpecialization: 'subj-automotive-service', currentRole: 'navigator' });
                    window.app.startScenario(window.SCENARIOS_DATA['subj-automotive-service'].scenarios[0]);
                });
                await onTheSquare('the station page', page, '#scene-illustration-host img', '#scene-illustration-host .scene-hotspot');
                const tall = await page.locator('#scene-illustration-host .scene-frame').evaluate((f) => f.getBoundingClientRect().height / innerHeight);
                expect(tall, 'an upright photo leaves room for the rest').toBeLessThan(0.72);
                await page.close();

                // The printed set.
                await hub.click('button[data-cl-tab="instructional-materials"]');
                await hub.click('button:has-text("Physical Cards")');
                await hub.evaluate(() => {
                    const select = document.getElementById('cards-scenario-select');
                    select.value = [...select.options].find((o) => o.textContent.includes('Brake Inspection Bay')).value;
                    return window.generateCaseMats();
                });
                // On paper the number (6.2 mm wide, on a preview of any scale)
                // stands beside the point, for it would cover what the point
                // shows; its line ends 3 mm from it.
                const gap = await hub.locator('.cm-scene').first().evaluate((s) => {
                    const { width, height } = s.querySelector('img').getBoundingClientRect();
                    const end = s.querySelector('.cm-scene-lines .is-line'), at = (k) => parseFloat(end.getAttribute(k)) / 100;
                    return Math.hypot((at('x2') - 0.8) * width, (at('y2') - 0.2) * height) / s.querySelector('.cm-scene-dot').getBoundingClientRect().width * 6.2;
                });
                expect(Math.abs(gap - 3), `the printed set: the line ends ${gap} mm from the square`).toBeLessThan(0.6);
                // As tall as a ready picture there, so the station stays on its sheet.
                const share = await hub.locator('.cm-scene').first().evaluate((s) => { const p = getComputedStyle(s.parentElement); return s.offsetHeight / (s.parentElement.clientWidth - parseFloat(p.paddingLeft) - parseFloat(p.paddingRight)); });
                expect(share, 'the photo on the sheet').toBeLessThan(0.68);

                // The same scene as the builder saved it before: percent of its frame, in the scene and in the story.
                await hub.evaluate(([sceneId, w, h]) => {
                    const store = JSON.parse(localStorage.getItem('__fakefs')), scene = store.customScenes[sceneId], s = w / h;
                    delete scene.pointsOn;
                    const x = Math.round((50 + 30 * Math.min(1, s / 1.6)) * 10) / 10, y = Math.round((50 - 30 * Math.min(1, 1.6 / s)) * 10) / 10;
                    Object.assign(scene.hotspots[0], { x, y });
                    Object.assign(store.customScenarios['fake-teacher-uid__custom-brake-inspection-bay'].locations[0].content.hotspots[0], { sceneX: x, sceneY: y });
                    localStorage.setItem('__fakefs', JSON.stringify(store));
                }, [SCENE_ID, W, H]);
                await student('an older scene in the AR view');
                await hub.reload({ waitUntil: 'load' });
                await seeded(hub);
                await open();
                await onTheSquare('an older scene in the builder', hub, '#sb-canvas-img', '#sb-canvas .scene-hotspot', 'middle');
            } finally {
                await ownBrowser.close();
            }
        });
    }

    // ── Scene library (pick a drawn scene in place of a photo) ──────────────
    // The scene doc then stores the scene's page-relative path as `image`.
    // Nothing on the student side changed for this: the same code that shows
    // an uploaded photo must show the library file, in the scene viewer and
    // on the printed set's first side.
    test('scene library: pick the fault version, publish, students and the print kit show the same file', async ({ baseURL }) => {
        test.setTimeout(150_000);
        const LIB_PATH = 'assets/scene-library/marsvet-stem/science-lab-fault.svg';
        const ownBrowser = await chromium.launch();
        const context = await ownBrowser.newContext({ viewport: { width: 1380, height: 1000 }, baseURL });
        await installFakeFirebase(context);
        await cameraSwitchOff(context);   // the screen view, as the fixture's contexts
        try {
            const hub = await context.newPage();
            const hubErrors = [];
            hub.on('pageerror', (e) => hubErrors.push(e.message.split('\n')[0]));
            hub.on('dialog', (d) => d.accept());
            await hub.goto('/hub.html', { waitUntil: 'load' });
            await hubUp(hub);
            await seedStore(hub);
            await seeded(hub);

            await hub.click('button.tab-btn:has-text("Content Library")');
            await hub.click('button[data-cl-tab="scene-builder"]');
            await hub.selectOption('#sb-scenario-select', 'custom-brake-inspection-bay');
            await hub.selectOption('#sb-location-select', 'loc_1');

            // Escape closes the library without touching the scene.
            await hub.click('#sb-library-btn');
            const dialog = hub.locator('[data-scene-library]');
            await expect(dialog).toHaveCSS('position', 'static');
            await expect(dialog).toHaveAccessibleName('Scene library');
            await expect(hub.locator('#sb-upload-row + [data-scene-library]')).toHaveCount(1);
            await expect(hub.locator('#sb-upload-row')).toHaveAttribute('inert', '');
            await expect(dialog.locator('[role="radio"][data-variant="normal"]')).toBeFocused();
            await expect(dialog).toBeVisible();
            const LIBRARY = JSON.parse(readFileSync(resolve(here, '..', '..', 'ar-app', 'assets', 'scene-library', 'marsvet-stem', 'pack.json'), 'utf8'));
            await expect(dialog.locator('.slib-card')).toHaveCount(LIBRARY.scenes.length);
            // Subject buttons: All, then the pack's groups. A subject shows
            // only its own scenes, for either version; All shows them all.
            const subjects = dialog.locator('.slib-chip');
            const shownCards = dialog.locator('.slib-card:visible');
            const inGroup = (g) => LIBRARY.scenes.filter((s) => s.group === g).length;
            await expect(subjects).toHaveCount(LIBRARY.groups.length + 1);
            await expect(subjects.first()).toHaveAttribute('aria-pressed', 'true');
            await dialog.locator('.slib-chip[data-group="marsvet-stem/environment"]').click();
            await expect(dialog.locator('.slib-chip[data-group="marsvet-stem/environment"]')).toHaveAttribute('aria-pressed', 'true');
            await expect(shownCards).toHaveCount(inGroup('environment'));
            await expect(dialog.locator('.slib-card[data-scene="recycling-centre"]')).toBeVisible();
            await expect(dialog.locator('.slib-card[data-scene="science-lab"]')).toBeHidden();
            await dialog.locator('button[role="radio"][data-variant="fault"]').click();
            await expect(shownCards).toHaveCount(inGroup('environment'));
            await dialog.locator('button[role="radio"][data-variant="normal"]').click();
            await subjects.first().focus();
            await hub.keyboard.press('Enter');
            await expect(shownCards).toHaveCount(LIBRARY.scenes.length);
            await hub.keyboard.press('Escape');
            await expect(hub.locator('[data-scene-library]')).toHaveCount(0);
            await expect(hub.locator('#sb-library-btn')).toBeFocused();
            await expect(hub.locator('#sb-editor')).toBeHidden();

            // Pick the fault version of the science lab.
            await hub.click('#sb-library-btn');
            await dialog.locator('button[role="radio"][data-variant="fault"]').click();
            await expect(dialog.locator('button[role="radio"][data-variant="fault"]')).toHaveAttribute('aria-checked', 'true');
            const card = dialog.locator('.slib-card[data-scene="science-lab"]');
            await expect(card.locator('img')).toHaveAttribute('src', LIB_PATH);
            await card.click();
            await expect(hub.locator('#sb-library-btn')).toBeFocused();
            await expect(hub.locator('[data-scene-library]')).toHaveCount(0);
            await expect(hub.locator('#sb-editor')).toBeVisible();
            await expect(hub.locator('#sb-canvas-img')).toHaveAttribute('src', LIB_PATH);
            await expect.poll(() => hub.locator('#sb-canvas-img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
            await expect(hub.locator('#sb-image-meta')).toHaveText('1200×800 · scene library');

            // Hotspots exactly as on a photo.
            await hub.locator('#sb-canvas').click({ position: { x: 220, y: 160 } });
            await hub.fill('#sb-hs-1-label-en', 'Fume hood');
            await hub.fill('#sb-hs-1-label-el', 'Απαγωγός');
            await hub.fill('#sb-hs-1-obs-en', 'What does the light on the hood tell you?');
            await hub.fill('#sb-hs-1-obs-el', 'Τι σου λέει η λυχνία του απαγωγού;');
            await expect(hub.locator('#sb-preview .scene-frame img')).toHaveAttribute('src', LIB_PATH);

            await hub.click('button:has-text("Save & publish scene")');
            await expect(hub.locator('#sb-status')).toContainText(/published/i, { timeout: 10_000 });
            const scene = await hub.evaluate((sceneId) => {
                const store = JSON.parse(localStorage.getItem('__fakefs') || '{}');
                return store.customScenes?.[sceneId];
            }, SCENE_ID);
            expect(scene.image).toBe(LIB_PATH);
            expect(scene.imageW).toBe(1200);
            expect(scene.imageH).toBe(800);
            expect(scene.hotspots).toHaveLength(1);
            expect(hubErrors).toEqual([]);

            // Student scene viewer: the same file, loaded, with the dot.
            const nav = await context.newPage();
            await nav.goto('/scene-viewer.html?scenario=custom-brake-inspection-bay&location=0&role=navigator&condition=AR_ASYM',
                { waitUntil: 'load' });
            await expect(nav.locator('#scene-image')).toHaveAttribute('src', LIB_PATH, { timeout: 10_000 });
            await expect.poll(() => nav.locator('#scene-image').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
            await expect(nav.locator('.scene-hotspot[data-hotspot-id]:visible')).toHaveCount(1);
            await nav.close();

            // The printed set: the same file, loaded, with the dot.
            await hub.click('button[data-cl-tab="instructional-materials"]');
            await hub.click('button:has-text("Physical Cards")');
            await hub.evaluate(() => {
                const select = document.getElementById('cards-scenario-select');
                const opt = [...select.options].find((o) => o.textContent.includes('Brake Inspection Bay'));
                select.value = opt.value;
            });
            await hub.evaluate(() => window.generateCaseMats());
            const printed = hub.locator('#physical-cards-output .cm-scene img');
            await expect(printed).toHaveAttribute('src', LIB_PATH, { timeout: 10_000 });
            await expect.poll(() => printed.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
            await expect(hub.locator('#physical-cards-output .cm-scene-dot')).toHaveCount(1);
        } finally {
            await ownBrowser.close();
        }
    });

    // ── Objects (drag from the pool, give a motion) ────────────────────────
    // The teacher drags drawn objects onto a library scene or a photo and
    // gives each a motion. On save the hub joins the background, the objects
    // and their motions into ONE SVG stored as the scene's `image`; nothing
    // on the student side changed for this. The student picture must load,
    // must move, and must hold still for reduced motion. `objects` and
    // `base` beside it let the teacher reopen the scene and edit it again.
    test('objects: drag onto a scene, give motions, publish; students see the picture move; reopening restores them', async ({ baseURL }) => {
        test.setTimeout(180_000);
        const LIB_PATH = 'assets/scene-library/marsvet-stem/science-lab.svg';
        const ownBrowser = await chromium.launch();
        const context = await ownBrowser.newContext({ viewport: { width: 1380, height: 1000 }, baseURL });
        await installFakeFirebase(context);
        await cameraSwitchOff(context);   // the screen view, as the fixture's contexts
        const readScene = (page) => page.evaluate((sceneId) => {
            const store = JSON.parse(localStorage.getItem('__fakefs') || '{}');
            return store.customScenes?.[sceneId];
        }, SCENE_ID);
        const svgOf = (image) => decodeURIComponent(image.slice(image.indexOf(',') + 1));
        const openBuilder = async (hub) => {
            await hub.click('button.tab-btn:has-text("Content Library")');
            await hub.click('button[data-cl-tab="scene-builder"]');
            await hub.selectOption('#sb-scenario-select', 'custom-brake-inspection-bay');
            await hub.selectOption('#sb-location-select', 'loc_1');
        };
        try {
            const hub = await context.newPage();
            const hubErrors = [];
            hub.on('pageerror', (e) => hubErrors.push(e.message.split('\n')[0]));
            hub.on('dialog', (d) => d.accept());
            await hub.goto('/hub.html', { waitUntil: 'load' });
            await hubUp(hub);
            await seedStore(hub);
            await seeded(hub);
            await openBuilder(hub);

            // A library scene as the background.
            await hub.click('#sb-library-btn');
            await hub.locator('[data-scene-library] .slib-card[data-scene="science-lab"]').click();
            await expect(hub.locator('#sb-canvas-img')).toHaveAttribute('src', LIB_PATH);

            // Objects mode: the pool strip offers every object of the pack.
            const POOL = JSON.parse(readFileSync(resolve(here, '..', '..', 'ar-app', 'assets', 'object-pool', 'marsvet-stem', 'pack.json'), 'utf8'));
            await hub.click('[data-sb-mode="objects"]');
            await expect(hub.locator('[data-sb-mode="objects"]')).toHaveAttribute('aria-checked', 'true');
            await expect(hub.locator('#sb-pool-strip .sbo-tile')).toHaveCount(POOL.objects.length);
            // Grouped by subject: All, 3D (the objects with a 3D model), then
            // the pack's groups. A subject shows only its own objects; All
            // shows them all again.
            const chips = hub.locator('#sb-pool-groups .sbo-chip');
            await expect(chips).toHaveCount(POOL.groups.length + 2);
            await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
            await hub.click('#sb-pool-groups .sbo-chip[data-group="marsvet-stem/chemistry"]');
            await expect(hub.locator('#sb-pool-groups .sbo-chip[data-group="marsvet-stem/chemistry"]')).toHaveAttribute('aria-pressed', 'true');
            await expect(hub.locator('#sb-pool-strip .sbo-tile:visible'))
                .toHaveCount(POOL.objects.filter((o) => o.group === 'chemistry').length);
            await expect(hub.locator('.sbo-tile[data-key="marsvet-stem/beaker"]')).toBeVisible();
            await expect(hub.locator('.sbo-tile[data-key="marsvet-stem/desk-fan"]')).toBeHidden();
            await chips.first().click();
            await expect(hub.locator('#sb-pool-strip .sbo-tile:visible')).toHaveCount(POOL.objects.length);

            // The search box: the strip keeps the objects whose English or
            // Greek name holds every word typed (any case, with or without
            // accents), within the chosen subject.
            const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ς/g, 'σ');
            const named = (q, group) => POOL.objects.filter((o) => (!group || o.group === group)
                && fold(`${o.name.en} ${o.name.el}`).includes(fold(q))).length;
            const search = hub.locator('#sb-pool-search');
            const shownTiles = hub.locator('#sb-pool-strip .sbo-tile:visible');
            const empty = hub.locator('#sb-pool-empty');
            await expect(search).toHaveAttribute('placeholder', 'Type a name in English or Greek');
            await search.fill('FAN');
            await expect(shownTiles).toHaveCount(named('fan'));
            await expect(hub.locator('.sbo-tile[data-key="marsvet-stem/desk-fan"]')).toBeVisible();
            await expect(hub.locator('.sbo-tile[data-key="marsvet-stem/beaker"]')).toBeHidden();
            await expect(empty).toBeHidden();
            await search.fill('βρυση');   // Greek, typed without the accent
            await expect(shownTiles).toHaveCount(named('βρυση'));
            await expect(hub.locator('.sbo-tile[data-key="marsvet-stem/water-tap"]')).toBeVisible();
            // With a subject chosen as well: no tap among the chemistry
            // objects, so the empty-result message says what to do.
            expect(named('βρυση', 'chemistry')).toBe(0);
            await hub.click('#sb-pool-groups .sbo-chip[data-group="marsvet-stem/chemistry"]');
            await expect(shownTiles).toHaveCount(0);
            await expect(empty).toHaveText('No object in the chosen subject matches “βρυση”. Choose All to search every subject.');
            await expect(empty).toHaveAttribute('role', 'status');
            await chips.first().click();
            await expect(shownTiles).toHaveCount(named('βρυση'));
            await expect(empty).toBeHidden();
            await search.fill('turtle submarine');
            await expect(shownTiles).toHaveCount(0);
            await expect(empty).toHaveText('No object matches “turtle submarine”. Try another word.');
            // From the keyboard: Escape clears the search and stays in the
            // box; Down arrow goes to the first object found.
            await search.focus();
            await hub.keyboard.press('Escape');
            await expect(search).toHaveValue('');
            await expect(search).toBeFocused();
            await expect(shownTiles).toHaveCount(POOL.objects.length);
            await expect(empty).toBeHidden();
            await hub.click('#sb-pool-groups .sbo-chip[data-group="marsvet-stem/chemistry"]');
            await search.focus();
            await hub.keyboard.type('beak');
            await expect(shownTiles).toHaveCount(named('beak', 'chemistry'));
            await hub.keyboard.press('ArrowDown');
            await expect(hub.locator('.sbo-tile[data-key="marsvet-stem/beaker"]')).toBeFocused();
            // Back to every object for the rest of the test.
            await search.fill('');
            await chips.first().click();
            await expect(shownTiles).toHaveCount(POOL.objects.length);
            const items = hub.locator('#sb-canvas-objects .sbo-item');

            // Drag the desk fan from the strip onto the picture (the strip
            // scrolls sideways, so the tile is brought into view first).
            await hub.locator('.sbo-tile[data-key="marsvet-stem/desk-fan"]').scrollIntoViewIfNeeded();
            const canvasBox = await hub.locator('#sb-canvas').boundingBox();
            const fanTile = await hub.locator('.sbo-tile[data-key="marsvet-stem/desk-fan"]').boundingBox();
            await hub.mouse.move(fanTile.x + fanTile.width / 2, fanTile.y + fanTile.height / 2);
            await hub.mouse.down();
            await hub.mouse.move(canvasBox.x + canvasBox.width * 0.3, canvasBox.y + canvasBox.height * 0.45, { steps: 12 });
            await hub.mouse.up();
            await expect(items).toHaveCount(1);
            await expect(hub.locator('#sb-object-tools')).toContainText('Desk fan');
            await expect(hub.locator('#sb-obj-motion')).toHaveValue('spin');

            // A click puts the tap in the middle, dripping (its own motion).
            await hub.click('.sbo-tile[data-key="marsvet-stem/water-tap"]');
            await expect(items).toHaveCount(2);
            await expect(hub.locator('#sb-obj-motion')).toHaveValue('drip');

            // A third one, removed again with the Delete key (it has the focus).
            await hub.click('.sbo-tile[data-key="marsvet-stem/gear"]');
            await expect(items).toHaveCount(3);
            await hub.keyboard.press('Delete');
            await expect(items).toHaveCount(2);

            // The kettle starts with steam; its motion is changed to bubbles.
            await hub.locator('.sbo-tile[data-key="marsvet-stem/kettle"]').scrollIntoViewIfNeeded();
            await hub.click('.sbo-tile[data-key="marsvet-stem/kettle"]');
            await expect(items).toHaveCount(3);
            await expect(hub.locator('#sb-obj-motion')).toHaveValue('steam');
            await hub.selectOption('#sb-obj-motion', 'bubbles');

            // Select the fan, resize it and move it with the keyboard.
            const fan = items.first();
            await fan.click();
            await expect(hub.locator('#sb-object-tools')).toContainText('Desk fan');
            await hub.locator('#sb-obj-size').fill('20');
            await fan.focus();
            await hub.keyboard.press('Shift+ArrowRight');
            await hub.keyboard.press('ArrowDown');

            // Hotspots mode: the objects let clicks through, so a hotspot can
            // sit on top of one.
            await hub.click('[data-sb-mode="hotspots"]');
            // Clicking the mode button can scroll the page, so the fan is
            // brought back into view before its centre is clicked.
            await fan.scrollIntoViewIfNeeded();
            const fanBox = await fan.boundingBox();
            await hub.mouse.click(fanBox.x + fanBox.width / 2, fanBox.y + fanBox.height / 2);
            await expect(hub.locator('#sb-canvas .scene-hotspot')).toHaveCount(1);
            await hub.fill('#sb-hs-1-label-en', 'Fan');
            await hub.fill('#sb-hs-1-label-el', 'Ανεμιστήρας');
            await hub.fill('#sb-hs-1-obs-en', 'Is the fan running?');
            await hub.fill('#sb-hs-1-obs-el', 'Λειτουργεί ο ανεμιστήρας;');

            // The student preview shows the joined picture.
            await expect(hub.locator('#sb-preview .scene-frame img')).toHaveAttribute('src', /^data:image\/svg\+xml/, { timeout: 10_000 });

            await hub.click('button:has-text("Save & publish scene")');
            await expect(hub.locator('#sb-status')).toContainText(/published/i, { timeout: 10_000 });
            const scene = await readScene(hub);
            expect(scene.image).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
            expect(scene.image.length).toBeLessThan(400000);
            // Safe inside the print kit's src="" and in any URL.
            expect(scene.image).not.toMatch(/["'<>&#\s]/);
            expect(scene.imageW).toBe(1200);
            expect(scene.imageH).toBe(800);
            expect(scene.base).toBe(LIB_PATH);
            expect(scene.objects.map((o) => `${o.pack}/${o.id}/${o.motion}`))
                .toEqual(['marsvet-stem/desk-fan/spin', 'marsvet-stem/water-tap/drip', 'marsvet-stem/kettle/bubbles']);
            expect(scene.objects[0].w).toBe(20);
            expect(scene.hotspots).toHaveLength(1);
            const svg = svgOf(scene.image);
            expect(svg).toContain(`data-src="${LIB_PATH}"`);
            expect(svg).toContain('class="mv-m-spin"');
            expect(svg).toContain('class="mv-drop mv-d1"');
            expect(svg).toContain('class="mv-bub mv-b1"');
            expect(svg).toContain('@keyframes mv-spin');
            expect(svg).toContain('prefers-reduced-motion');
            expect(svg).not.toMatch(/<script|<foreignObject|href="http/i);
            expect(hubErrors).toEqual([]);

            // Student scene viewer: the picture loads and moves...
            const shot = async (page) => {
                // The picture alone: no dots over it.
                await page.evaluate(() => document.querySelectorAll('.scene-hotspot').forEach((d) => { d.style.visibility = 'hidden'; }));
                return page.locator('#scene-image').screenshot({ animations: 'allow' });
            };
            const nav = await context.newPage();
            const STUDENT = '/scene-viewer.html?scenario=custom-brake-inspection-bay&location=0&role=navigator&condition=AR_ASYM';
            await nav.goto(STUDENT, { waitUntil: 'load' });
            await expect(nav.locator('#scene-image')).toHaveAttribute('src', scene.image, { timeout: 10_000 });
            await expect.poll(() => nav.locator('#scene-image').evaluate((img) => img.naturalWidth)).toBe(1200);
            const a = await shot(nav);
            await expect.poll(async () => (await shot(nav)).equals(a), { message: 'the picture moves' }).toBe(false);
            await nav.close();
            // ...and holds still on a device set to reduce motion. Page-level
            // emulation (emulateMedia) does not reach the inside of an SVG
            // <img>; the browser-wide setting, like the phone's own, does.
            const still = await chromium.launch({ args: ['--force-prefers-reduced-motion'] });
            try {
                const page = await still.newPage();
                await page.setContent(`<img id="pic" src="${scene.image}" style="width:600px">`);
                await expect.poll(() => page.locator('#pic').evaluate((img) => img.naturalWidth)).toBe(1200);
                const c = await page.locator('#pic').screenshot({ animations: 'allow' });
                await page.waitForTimeout(500);   // a fixed wait on purpose: the picture must not move in it
                const d = await page.locator('#pic').screenshot({ animations: 'allow' });
                expect(c.equals(d)).toBe(true);
            } finally {
                await still.close();
            }

            // The printed set: the same picture, loaded.
            await hub.click('button[data-cl-tab="instructional-materials"]');
            await hub.click('button:has-text("Physical Cards")');
            await hub.evaluate(() => {
                const select = document.getElementById('cards-scenario-select');
                const opt = [...select.options].find((o) => o.textContent.includes('Brake Inspection Bay'));
                select.value = opt.value;
            });
            await hub.evaluate(() => window.generateCaseMats());
            const printed = hub.locator('#physical-cards-output .cm-scene img');
            await expect(printed).toHaveAttribute('src', scene.image, { timeout: 10_000 });
            await expect.poll(() => printed.evaluate((img) => img.naturalWidth)).toBe(1200);

            // Reopening: the library scene comes back as the background and
            // the three objects as objects, where they were.
            await hub.reload({ waitUntil: 'load' });
            await seeded(hub);
            await openBuilder(hub);
            await expect(hub.locator('#sb-canvas-img')).toHaveAttribute('src', LIB_PATH, { timeout: 10_000 });
            await hub.click('[data-sb-mode="objects"]');
            await expect(items).toHaveCount(3);

            // Swap the background for a photo: the objects stay, and the
            // photo travels inside the joined picture.
            await hub.setInputFiles('#sb-image-input', { name: 'bay.png', mimeType: 'image/png', buffer: TINY_PNG });
            await expect(hub.locator('#sb-canvas-img')).toHaveAttribute('src', /^data:image\/jpeg/);
            await expect(items).toHaveCount(3);
            await hub.click('button:has-text("Save & publish scene")');
            await expect(hub.locator('#sb-status')).toContainText(/published/i, { timeout: 10_000 });
            const photoScene = await readScene(hub);
            expect(photoScene.base).toBe('photo');
            expect(photoScene.objects).toHaveLength(3);
            expect(svgOf(photoScene.image)).toMatch(/<image class="mv-base"[^>]*xlink:href="data:image\/jpeg;base64,/);

            // ...and comes back out of it on reopening.
            await hub.reload({ waitUntil: 'load' });
            await seeded(hub);
            await openBuilder(hub);
            await expect(hub.locator('#sb-canvas-img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/, { timeout: 10_000 });
            await hub.click('[data-sb-mode="objects"]');
            await expect(items).toHaveCount(3);
            expect(hubErrors).toEqual([]);
        } finally {
            await ownBrowser.close();
        }
    });

    // ── Animations (Scene Builder → AR overlay) ─────────────────────────────
    // Authoring an effect on a hotspot must (a) persist on the scene doc and
    // (b) make the student scene-viewer register + activate the AR overlay
    // engine with that effect — and the bilingual in-world tag must flip with
    // the language toggle.
    test('animation: authored effect persists and activates the AR overlay (bilingual tag flips)', async ({ baseURL }) => {
        // Same hub-boot + reload + author + student-viewer chain as the full
        // loop above — the default 30 s is not enough on slower runners.
        test.setTimeout(120_000);
        const ownBrowser = await chromium.launch();
        const context = await ownBrowser.newContext({ viewport: { width: 1380, height: 1000 }, baseURL });
        await installFakeFirebase(context);
        await cameraSwitchOff(context);   // the screen view, as the fixture's contexts
        try {
            const hub = await context.newPage();
            hub.on('dialog', (d) => d.accept());
            await hub.goto('/hub.html', { waitUntil: 'load' });
            await hubUp(hub);
            await seedStore(hub);
            await seeded(hub);

            await hub.click('button.tab-btn:has-text("Content Library")');
            await hub.click('button[data-cl-tab="scene-builder"]');
            await hub.selectOption('#sb-scenario-select', 'custom-brake-inspection-bay');
            await hub.selectOption('#sb-location-select', 'loc_1');
            await hub.setInputFiles('#sb-image-input', { name: 'bay.png', mimeType: 'image/png', buffer: TINY_PNG });
            await expect(hub.locator('#sb-canvas-img')).toHaveAttribute('src', /^data:image\/jpeg/);

            // One all-roles hotspot with a thermal animation + bilingual tag.
            await hub.locator('#sb-canvas').click({ position: { x: 300, y: 200 } });
            await hub.fill('#sb-hs-1-label-en', 'Compressor head');
            await hub.fill('#sb-hs-1-label-el', 'Κεφαλή συμπιεστή');
            await hub.fill('#sb-hs-1-obs-en', 'Feel the head for excess heat.');
            await hub.fill('#sb-hs-1-obs-el', 'Ελέγξτε την κεφαλή για υπερθέρμανση.');
            // Open the animation block, choose the effect, fill the tag.
            await hub.locator('#sb-hs-1 summary:has-text("AR animation")').click();
            await hub.selectOption('#sb-hs-1-anim-type', 'thermal');
            await hub.fill('#sb-hs-1-anim-en', 'HOT 60°C');
            await hub.fill('#sb-hs-1-anim-el', 'ΖΕΣΤΟ 60°C');

            await hub.click('button:has-text("Save & publish scene")');
            await expect(hub.locator('#sb-status')).toContainText(/published/i, { timeout: 10_000 });

            // Persisted on the scene doc.
            const anim = await hub.evaluate((sceneId) => {
                const store = JSON.parse(localStorage.getItem('__fakefs') || '{}');
                const h = store.customScenes?.[sceneId]?.hotspots?.[0];
                return h && h.anim;
            }, SCENE_ID);
            expect(anim).toBeTruthy();
            expect(anim.type).toBe('thermal');
            expect(anim.text.en).toBe('HOT 60°C');
            expect(anim.text.el).toBe('ΖΕΣΤΟ 60°C');

            // Student: the overlay registers + activates with the effect.
            const nav = await context.newPage();
            await nav.goto('/scene-viewer.html?scenario=custom-brake-inspection-bay&location=0&role=navigator&lang=en&condition=AR_ASYM',
                { waitUntil: 'load' });
            await expect(nav.locator('#scene-image')).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 10_000 });
            await nav.waitForFunction(
                () => !!(window.AROverlay && window.AROverlay._state && window.AROverlay._state.active),
                null, { timeout: 10_000 });
            const faultAnim = await nav.evaluate(() => window.AROverlay._state.faults.map((f) => f.anim));
            expect(faultAnim).toContain('thermal');
            // In-world tag carries the EN text, then flips to EL on toggle (E3).
            await expect(nav.locator('.arov-tag')).toContainText('HOT 60°C', { timeout: 10_000 });
            await nav.click('#lang-toggle [data-lang="el"]');
            await expect(nav.locator('.arov-tag')).toContainText('ΖΕΣΤΟ 60°C', { timeout: 10_000 });
            await nav.close();
        } finally {
            await ownBrowser.close();
        }
    });
});
