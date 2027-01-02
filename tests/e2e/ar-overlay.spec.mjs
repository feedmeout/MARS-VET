/**
 * AR vertical-slice (Phase 1) smoke tests.
 *
 * Guards the role-aware, data-driven overlay engine that turns the Walk-in
 * Cooler scene (HVAC&Refrigeration · Week 1 · Location 0) into a genuinely
 * augmented one. What matters and is asserted here:
 *   1. It ACTIVATES on the one gated scene — swaps in the neutral target SVG,
 *      builds the current role's numbered hotspots from the location's real
 *      (bilingual, gradable) faults, and runs (or, under reduced-motion,
 *      renders a settled frame with no rAF loop).
 *   2. It is ROLE-AWARE — the collaborative jigsaw is preserved: the navigator
 *      sees temp/ice/defrost (no root cause); the recorder sees the worn
 *      gasket root cause. Tapping a hotspot feeds the existing observation
 *      tracker / research export.
 *   3. It is FEATURE-GATED — every other scene is completely untouched.
 *
 * Pure client-side; no Firebase Auth or network round-trip required.
 */

import { test, expect, cameraSwitchOff } from '../fixtures.mjs';

// The backend is the in-page fake, with nobody signed in, as on a student's device.
test.use({ fakeFirebase: { user: null } });

const gated = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=${role}`;
// A context with NO registered AR config. Every real (scenario, location) now has a scene config
// (full build-out), so the feature-gate control points at an UNREGISTERED scenario id: scene-viewer
// returns early ("Scenario not found", never calls maybeActivate), which is the cleanest test of
// "a scene not in the registry is left completely untouched".
const UNGATED = '/scene-viewer.html?scenario=__unregistered-control__&location=0&role=navigator';
const condenser = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-01&location=1&role=${role}`;
const tech03 = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-03&location=0&role=${role}`;

const waitActive = (page) =>
    page.waitForFunction(
        () => !!(window.AROverlay && window.AROverlay._state && window.AROverlay._state.active),
        null,
        { timeout: 15000 }
    );
const faultIds = (page) => page.evaluate(() => window.AROverlay._state.faults.map((f) => f.id));
const markedTotal = (page) => page.evaluate(() => window.ARHotspots.getObservationState().markedTotal);

// Option B (Inspection Findings): a ring tap only FOCUSES a clue in the findings
// band — the student's logged verdict (a band option) is what marks it observed.
// The helpers below drive that real path so the markers, tracker, report gate and
// overlay state all agree.
//
// observeAll: log a verdict for every role clue via ARHotspots' public mark path
// (what the band does when an option is picked). Greens the markers, advances the
// tracker and — in deferMark mode — syncs the overlay's S.logged so the
// collaboration nudge / completion logic fire. The settled scene is clean until
// every clue is observed.
const observeAll = (page) =>
    page.evaluate(() => {
        window.AROverlay._state.faults.forEach((f) => {
            const it = window.ARHotspots.getObservationState().items.find((x) => x.id === f.id);
            if (!(it && it.marked)) {
                const n = document.querySelector('.scene-hotspot[data-hotspot-id="' + f.id + '"]');
                if (n) n.click();
            }
        });
        // Each synthetic click above also FOCUSES that clue in the findings band
        // (the band's bare-hotspot listener), and the band deliberately withholds
        // the docked "Begin inspection report" CTA while an UNANSWERED clue is
        // focused. The real flow can't hit that state — the verdict that marks
        // the final clue also makes it judged — so step back to the idle picker,
        // where completion alone unlocks the CTA.
        const back = document.getElementById('fd-back');
        if (back) back.click();
    });
// The Finding Builder now HIDES the target word (a real cloze), so the chip no
// longer reveals it. Derive the correct word from the scene data via the
// definition shown in the builder, then click that word button.
const pickBuilderWord = async (page) => {
    const correct = await page.evaluate(() => {
        const g = (document.querySelector('#fd-build .fd-gloss') || {}).textContent || '';
        const scenes = window.AR_SCENES || {};
        for (const sid in scenes) for (const lk in scenes[sid]) {
            const vis = (scenes[sid][lk] && scenes[sid][lk].visuals) || {};
            for (const id in vis) {
                const note = vis[id] && vis[id].note;
                if (!note || !note.gloss) continue;
                const en = note.gloss.en || '', el = note.gloss.el || '';
                const isEl = !!(el && g.indexOf(el) !== -1);
                if ((en && g.indexOf(en) !== -1) || isEl) {
                    const ok = (note.options || []).find((o) => o.ok);
                    if (!ok) return null;
                    return isEl ? (ok.word.el || ok.word.en) : (ok.word.en || ok.word.el);
                }
            }
        }
        return null;
    });
    if (correct) {
        await page.evaluate((t) => {
            const b = [...document.querySelectorAll('#fd-build .fd-word')].find((x) => x.textContent.trim() === t);
            if (b) b.click();
        }, correct);
    }
    return correct;
};
// The card asks the two-option judgement FIRST; only the correct call opens the
// Finding Builder below it. Derive the correct call from the scene data via the
// question on the card (the correct option is not always listed first), then
// click that option. Returns the label clicked, or null when the clue has no
// judgement on screen.
const makeCorrectCall = async (page) => {
    await page.waitForSelector('#fd-opts.show, #fd-build.show');
    return page.evaluate(() => {
        if (!document.querySelector('#fd-opts.show')) return null;
        const q = ((document.getElementById('fd-q') || {}).textContent || '').trim();
        const buttons = [...document.querySelectorAll('#fd-opts .fd-opt')];
        const scenes = window.AR_SCENES || {};
        for (const sid in scenes) for (const lk in scenes[sid]) {
            const vis = (scenes[sid][lk] && scenes[sid][lk].visuals) || {};
            for (const id in vis) {
                const j = vis[id] && vis[id].judge;
                if (!j || !j.q) continue;
                const isEl = !!(j.q.el && q === j.q.el);
                if (q !== j.q.en && !isEl) continue;
                const ok = (j.opts || []).find((o) => o.ok);
                if (!ok) continue;
                const label = isEl ? (ok.label.el || ok.label.en) : (ok.label.en || ok.label.el);
                const b = buttons.find((x) => x.textContent.trim() === label);
                if (b) { b.click(); return label; }
            }
        }
        return null;
    });
};
// Make the call in the findings band for the currently focused clue — logs the
// verdict, which marks the clue observed: the correct judgement, then (a clue
// with `note`) the correct word in the Finding Builder it opens.
const judgeFocused = async (page) => {
    // Tapping a clue opens its task directly (no zoom step); make the call.
    await makeCorrectCall(page);
    if (await page.locator('#fd-build.show').count()) {
        await pickBuilderWord(page);
    }
};

test('AR slice activates on the Walk-in Cooler and swaps in the neutral target', async ({ page }) => {
    await page.goto(gated('navigator'));
    await waitActive(page);
    // Faults are the overlay, so the displayed scene is the NEUTRAL redraw.
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /walk_in_cooler_target\.svg$/);
    // The default pulsing observation dots are hidden while augmented.
    await expect(page.locator('.scene-image-wrapper')).toHaveClass(/arov-on/);
    // Observe (judge) every clue: the "Begin inspection report" CTA appears in
    // the findings band (Option B owns it; the on-scene CTA is suppressed so
    // there aren't two identical buttons), gated on completion.
    await observeAll(page);
    await expect(page.locator('#fd-report')).toHaveClass(/ready/);
    await expect(page.locator('#fd-report-btn')).toHaveText(/Begin inspection report/i);
    // the duplicate on-scene CTA stays hidden in findings (deferMark) mode
    await page.evaluate(() => window.AROverlay._seek(window.AROverlay._state.duration - 1));
    await expect(page.locator('.arov-cta')).toHaveCSS('opacity', '0');
});

test('role-aware: navigator sees temp/ice/defrost (no root cause); recorder sees the gasket', async ({ page }) => {
    // 2 full navigations — see the TOURISM-05 Loc 1 role-split note. Measured
    // at ~25s per load in a sandbox that cannot reach the CDN, so two do not
    // fit the default budget either. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    await page.goto(gated('navigator'));
    await waitActive(page);
    const nav = await faultIds(page);
    expect(nav).toContain('temp_display_warning');
    expect(nav).toContain('frost_on_evaporator');
    expect(nav).toContain('defrost_timer_fault');
    expect(nav).not.toContain('worn_door_gasket'); // root cause hidden from the navigator — the jigsaw
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);

    await page.goto(gated('recorder'));
    await waitActive(page);
    const rec = await faultIds(page);
    expect(rec).toContain('worn_door_gasket');     // recorder owns the root-cause observation
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(true);
});

test('numbered hotspots match the role fault set and feed the observation tracker', async ({ page }) => {
    await page.goto(gated('navigator'));
    await waitActive(page);
    const n = (await faultIds(page)).length;
    await expect(page.locator('.arov-hotspot')).toHaveCount(n);
    // Tap ① (temperature) → FOCUSES the clue in the findings band (it does not
    // mark it). The tracker only advances once the student LOGS a verdict.
    await page.evaluate(() => window.AROverlay._seek(8));
    await page.locator('.arov-hotspot').nth(0).click();
    await expect(page.locator('#fd-card')).toHaveClass(/show/);
    expect(await markedTotal(page)).toBe(0);            // tap alone does not mark
    await judgeFocused(page);                            // pick a call → logs the verdict
    await expect
        .poll(() => markedTotal(page))
        .toBeGreaterThanOrEqual(1);
});

test('marking one hotspot keeps every other ring visible and tappable', async ({ page }) => {
    // Regression: tapping a ring pins+pauses the timeline at that fault's mid-point. The rings
    // used to reveal per-beat, so pinning the first one froze time before the later rings appeared
    // and they never showed — leaving the learner unable to log the remaining observations.
    await page.goto(gated('navigator'));
    await waitActive(page);
    await page.evaluate(() => window.AROverlay._seek(7)); // just past the intro
    const rings = page.locator('.arov-hotspot');
    await expect(rings).toHaveCount(3);
    for (let i = 0; i < 3; i++) await expect(rings.nth(i)).toBeVisible();
    await rings.nth(0).click(); // focuses + pins + pauses the timeline
    await expect(rings.nth(1)).toBeVisible();
    await expect(rings.nth(2)).toBeVisible();
    // Each ring tap focuses its clue in the band; logging the verdict marks it.
    await judgeFocused(page);
    await rings.nth(1).click();
    await judgeFocused(page);
    await rings.nth(2).click();
    await judgeFocused(page);
    await expect
        .poll(() => markedTotal(page))
        .toBeGreaterThanOrEqual(3);
});

test('the logged verdict greens the ring (not the tap); re-tapping a judged ring never changes the count', async ({ page }) => {
    // Option B: a ring tap only FOCUSES the clue; the student's LOGGED verdict is
    // what marks it observed and greens the ring. Re-tapping a judged ring just
    // re-focuses it (the logged row), and must never alter the count.
    await page.goto(gated('navigator'));
    await waitActive(page);
    await page.evaluate(() => window.AROverlay._seek(7));
    const ring0 = page.locator('.arov-hotspot').nth(0);
    await ring0.click();                                  // focus only — no mark
    await expect(ring0).not.toHaveClass(/is-logged/);
    expect(await markedTotal(page)).toBe(0);
    await judgeFocused(page);                             // pick a call → marks it
    await expect(ring0).toHaveClass(/is-logged/);
    expect(await markedTotal(page)).toBe(1);
    await ring0.click(); // re-tap a judged ring: re-focuses (shows the logged state)
    await expect(page.locator('#fd-build .fd-built-done')).toBeVisible(); // builder's "Logged to the report" row
    await ring0.click();
    await expect(ring0).toHaveClass(/is-logged/);
    expect(await markedTotal(page)).toBe(1);
});

test('inspection findings: tap focuses a clue with the Finding Builder (vocab + finding sentence, never the diagnosis), formative + bilingual', async ({ page }) => {
    // A marker tap focuses the clue in the findings band. The card asks the
    // two-option judgement first; the correct call opens the Finding Builder
    // below it on the same card: a professional finding sentence (carrying the
    // reading) with one blank from a word bank.
    // The diagnosis is suppressed and never appears; a wrong word gets a gentle
    // LANGUAGE hint (no logging); everything follows the EN/EL toggle.
    await page.goto(gated('navigator'));
    await waitActive(page);
    await expect(page.locator('#fd-eyebrow')).toHaveText(/Inspection findings/i);
    await page.evaluate(() => window.AROverlay._seek(8)); // settle so the rings are tappable
    await page.locator('.arov-hotspot').first().click();  // ① temperature → focus → the finding task
    await expect(page.locator('#fd-card')).toHaveClass(/show/);
    // tapping the clue opens its judgement directly (no zoom step); the cloze waits
    await expect(page.locator('#fd-opts .fd-opt')).toHaveCount(2);
    await expect(page.locator('#fd-build')).not.toHaveClass(/show/);
    expect(await makeCorrectCall(page)).not.toBeNull();
    expect(await markedTotal(page)).toBe(0); // the call alone does not log a cloze clue
    // Finding Builder: a sentence carrying the reading + a word bank, labelled
    await expect(page.locator('#fd-build')).toHaveClass(/show/);
    await expect(page.locator('#fd-build .fd-build-h')).toHaveText(/Finding Builder/i);
    // the target word is HIDDEN until solved (a real cloze): the chip shows the
    // fill-in placeholder and the DEFINITION is the clue, never the answer
    await expect(page.locator('#fd-vocab')).toHaveText(/fill in/i);
    await expect(page.locator('#fd-build .fd-gloss')).toContainText(/rises above the allowed limit/i);
    await expect(page.locator('#fd-build')).toContainText(/2–4 °C target/);
    await expect(page.locator('#fd-build .fd-word')).toHaveCount(3);
    // the diagnosis/cause must never surface (callout suppressed; observation only)
    await expect(page.locator('#inspection-findings')).not.toContainText(/setpoint|gasket|seal/i);
    await expect(page.locator('.arov-callout')).toBeHidden();
    await expect(page.locator('.arov-callout')).toHaveCSS('opacity', '0');
    // a WRONG word gets a gentle language hint — never the cause — and does NOT log
    await page.evaluate(() => {
        const b = [...document.querySelectorAll('#fd-build .fd-word')].find((x) => x.textContent.trim() === 'meets');
        if (b) b.click();
    });
    await expect(page.locator('.fd-bhint')).toBeVisible();
    await expect(page.locator('.fd-bhint')).not.toContainText(/gasket|seal|setpoint/i);
    expect(await markedTotal(page)).toBe(0); // a wrong word is formative — nothing logged
    await page.click('#lang-toggle [data-lang="el"]'); // → EL
    await expect(page.locator('#fd-eyebrow')).toHaveText(/Ευρήματα ελέγχου/);     // chrome follows the toggle
    await expect(page.locator('#fd-vocab')).toHaveText(/συμπλήρωσε/);             // builder chip follows the toggle (word still hidden)
    await expect(page.locator('#fd-build .fd-gloss')).toContainText(/ξεπερνά το επιτρεπτό όριο/); // definition clue localises
});

test('single-language: the report CTA shows only the active language (research §8)', async ({ page }) => {
    // §8: content shows ONE language at a time — the report CTA (now in the
    // findings band) must never render both EN and EL at once.
    const EN = 'Begin inspection report';
    const EL = 'Ξεκίνα την αναφορά ελέγχου';
    await page.goto(gated('navigator'));
    await waitActive(page);
    await observeAll(page);
    const report = page.locator('#fd-report');
    await expect(report).toHaveClass(/ready/);
    await expect(page.locator('#fd-report-label')).toHaveText(EN);
    expect(await report.textContent()).not.toContain(EL); // the other language must NOT be present
    await page.click('#lang-toggle [data-lang="el"]'); // → EL
    await expect(page.locator('#fd-report-label')).toHaveText(EL);
    expect(await report.textContent()).not.toContain(EN);
});

test('mobile: no collaboration note over the scene; the panel\'s all-done line says it', async ({ page }) => {
    // The pinned "share with your team" note does not sit over the top
    // of the scene (rings near the top would be dropped clear of it). The scene
    // viewer has its own findings panel, so the note is not built there: the
    // panel's all-done line carries its sentence. The camera demo, which has no
    // such panel, keeps it on the picture.
    // hvac-06 loc1 / recorder has no root (so the note is due).
    await page.setViewportSize({ width: 412, height: 915 }); // Pixel-7-ish portrait
    await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-06&location=1&role=recorder');
    await waitActive(page);
    await observeAll(page);
    await page.evaluate(() => window.AROverlay._seek(window.AROverlay._state.duration - 1));
    await expect(page.locator('.arov-collab')).toHaveCount(0);
    await expect(page.locator('#fd-empty-text')).toContainText('Share what you found with your team to find the cause.');
});

test('reduced-motion renders a settled frame with no animation loop', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    await cameraSwitchOff(ctx);   // the screen view, as the fixture's contexts
    const page = await ctx.newPage();
    await page.goto(gated('recorder'));
    await waitActive(page);
    expect(await page.evaluate(() => window.AROverlay._state.reduced)).toBe(true);
    expect(await page.evaluate(() => window.AROverlay._state.raf)).toBeFalsy(); // no rAF
    await expect(page.locator('.arov-hotspot')).toHaveCount(3);
    await ctx.close();
});

test('feature gate: a scene not in the registry is completely untouched', async ({ page }) => {
    await page.goto(UNGATED);
    await page.waitForLoadState('domcontentloaded');
    // A fixed wait on purpose: time for the overlay to come up, were it
    // going to. It must not.
    await page.waitForTimeout(1500);
    expect(await page.locator('.arov-root').count()).toBe(0);
    expect(await page.evaluate(() => !!(window.AROverlay && window.AROverlay._state && window.AROverlay._state.active))).toBe(false);
    await expect(page.locator('#scene-image')).not.toHaveAttribute('src', /_target\.svg$/);
});

test('config-driven: HVAC-03 technician view activates with the airflow blockage as root', async ({ page }) => {
    await page.goto(tech03('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /technician_view_target\.svg$/);
    // navigator sees the shared records, the airflow blockage (root) and the thermal scan;
    // NOT the recorder-only blank fields or the narrator-only phone recording.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['tech_install_records', 'thermal_camera_scan', 'wall_extension_blockage']);
    const roots = await page.evaluate(() => window.AROverlay._state.faults.filter(f => f.root).map(f => f.id));
    expect(roots).toEqual(['wall_extension_blockage']);
});

test('config-driven: HVAC-03 role split — recorder gets the blank fields, not the blockage', async ({ page }) => {
    await page.goto(tech03('recorder'));
    await waitActive(page);
    const ids = await faultIds(page);
    expect(ids).toContain('blank_limitation_fields');
    expect(ids).not.toContain('wall_extension_blockage');
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

test('in-app navigation rebuilds the overlay for the new location (no stale faults)', async ({ page }) => {
    // Regression: going Walk-in Cooler → Condenser while the overlay is active used to keep the
    // first scene's faults over the new art (maybeActivate took the re-render fast-path).
    await page.goto(gated('navigator'));            // Location 1 (Walk-in Cooler)
    await waitActive(page);
    expect(await faultIds(page)).toContain('temp_display_warning');
    await page.evaluate(() => window.nextLocation()); // → Location 2 (Condenser)
    await page.waitForFunction(
        () => window.AROverlay._state.active && window.AROverlay._state.faults.some(f => f.id === 'elevated_high_pressure'),
        null, { timeout: 8000 }
    );
    const ids = await faultIds(page);
    expect(ids).toContain('elevated_high_pressure');     // rebuilt for the condenser
    expect(ids).not.toContain('temp_display_warning');   // no stale Walk-in faults
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /condenser_unit_target\.svg$/);
});

test('config-driven: condenser unit (Location 2) activates from its registry config', async ({ page }) => {
    await page.goto(condenser('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /condenser_unit_target\.svg$/);
    // navigator sees the shared core (pressure + dirty coils) and hears the laboured compressor,
    // but NOT the recorder/critic-only intake or the critic-only service record.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['dirty_condenser_coils', 'elevated_high_pressure', 'laboured_compressor']);
});

test('config-driven: condenser role split — critic gets the intake + service record', async ({ page }) => {
    await page.goto(condenser('critic'));
    await waitActive(page);
    const ids = await faultIds(page);
    expect(ids).toContain('blocked_air_intake');
    expect(ids).toContain('service_history_gap');
    expect(ids).not.toContain('laboured_compressor');
    // hotspots match the role's fault set and remain tappable
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

const freezer = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-02&location=0&role=${role}`;

test('config-driven: freezer interior (HVAC-02 Loc 0) activates from its registry config', async ({ page }) => {
    await page.goto(freezer('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /freezer_interior_target\.svg$/);
    // navigator: shared critical temp + the dry-coils clue + the alarm-timeline placard;
    // NOT the recorder/critic inventory or the narrator/recorder floor water.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['alarm_timeline_placard', 'dry_evaporator_coils', 'freezer_temp_critical']);
});

test('config-driven: freezer role split — recorder gets inventory + floor water, not the coils', async ({ page }) => {
    await page.goto(freezer('recorder'));
    await waitActive(page);
    const ids = await faultIds(page);
    expect(ids).toContain('thawed_inventory_damage');
    expect(ids).toContain('floor_water_evidence');
    expect(ids).not.toContain('dry_evaporator_coils');
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

const compressor = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-02&location=1&role=${role}`;

test('config-driven: compressor room (HVAC-02 Loc 1) activates with low-oil as root cause', async ({ page }) => {
    await page.goto(compressor('recorder'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /compressor_unit_target\.svg$/);
    // recorder sees the silent compressor (shared), the low-oil ROOT cause, and the overdue log.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['low_oil_sight_glass', 'maintenance_log_overdue', 'silent_compressor']);
    // exactly one root, and it's the low-oil sight glass
    const roots = await page.evaluate(() => window.AROverlay._state.faults.filter(f => f.root).map(f => f.id));
    expect(roots).toEqual(['low_oil_sight_glass']);
});

test('config-driven: compressor role split — navigator gets E07 + burnt contactor, not the oil/log', async ({ page }) => {
    await page.goto(compressor('navigator'));
    await waitActive(page);
    const ids = await faultIds(page);
    expect(ids).toContain('error_code_e07');
    expect(ids).toContain('burnt_contactor');
    expect(ids).not.toContain('maintenance_log_overdue');
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

const customer = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-03&location=1&role=${role}`;

test('config-driven: HVAC-03 customer view activates with the salesperson promise as root', async ({ page }) => {
    await page.goto(customer('narrator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /customer_view_target\.svg$/);
    // narrator sees the shared diary, the salesperson promise (root) and the neighbour/heat;
    // NOT the critic-only consumer-law printout or the navigator-only call history.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['customer_temp_diary', 'neighbor_heat_testimony', 'salesperson_email_promise']);
    const roots = await page.evaluate(() => window.AROverlay._state.faults.filter(f => f.root).map(f => f.id));
    expect(roots).toEqual(['salesperson_email_promise']);
});

test('config-driven: HVAC-03 customer role split — critic gets the consumer-law printout', async ({ page }) => {
    await page.goto(customer('critic'));
    await waitActive(page);
    const ids = await faultIds(page);
    expect(ids).toContain('consumer_law_printout');
    expect(ids).not.toContain('service_call_history');
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

const odu = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-04&location=0&role=${role}`;

test('config-driven: HVAC-04 outdoor unit area activates (handover, no single root)', async ({ page }) => {
    await page.goto(odu('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /outdoor_unit_area_target\.svg$/);
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['hvac04_odu1_ready', 'hvac04_odu2_breaker_wait']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
});

test('config-driven: HVAC-04 role split — critic gets the bend hazard + low materials', async ({ page }) => {
    await page.goto(odu('critic'));
    await waitActive(page);
    const ids = await faultIds(page);
    expect(ids).toContain('hvac04_odu3_bend_hazard');
    expect(ids).toContain('hvac04_materials_low');
    expect(ids).not.toContain('hvac04_odu2_breaker_wait');
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

const iua = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-04&location=1&role=${role}`;

test('config-driven: HVAC-04 indoor units area activates (corridor handover)', async ({ page }) => {
    await page.goto(iua('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /indoor_units_area_target\.svg$/);
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['hvac04_room105_drain', 'hvac04_room207_parts']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
});

test('config-driven: HVAC-04 indoor role split — recorder gets the available floors', async ({ page }) => {
    await page.goto(iua('recorder'));
    await waitActive(page);
    const ids = await faultIds(page);
    expect(ids).toContain('hvac04_floor3_available');
    expect(ids).not.toContain('hvac04_room207_parts');
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

const wic5 = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-05&location=0&role=${role}`;

test('config-driven: HVAC-05 walk-in cooler activates; seized TEV root is held by the recorder only', async ({ page }) => {
    // 2 full navigations — see the TOURISM-05 Loc 1 role-split note. Measured
    // at ~25s per load in a sandbox that cannot reach the CDN, so two do not
    // fit the default budget either. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    // The root cause (seized TEV) is exclusive to the recorder — the collaborative
    // jigsaw — so every other role must share to reach it and gets the collab nudge.
    await page.goto(wic5('recorder'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /05_walk-in-cooler_target\.svg$/);
    const recRoots = await page.evaluate(() => window.AROverlay._state.faults.filter(f => f.root).map(f => f.id));
    expect(recRoots).toEqual(['hvac05_tev_stuck_closed']);   // recorder holds the root
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(true);

    // The navigator does NOT see the root (the jigsaw) → no root in its faults, and the collab nudge shows.
    await page.goto(wic5('navigator'));
    await waitActive(page);
    const navIds = await faultIds(page);
    expect(navIds).toContain('hvac05_suction_pressure_low');
    expect(navIds).not.toContain('hvac05_tev_stuck_closed');
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
});

test('config-driven: HVAC-05 role split — recorder gets substitute valve + prior repair marks', async ({ page }) => {
    await page.goto(wic5('recorder'));
    await waitActive(page);
    const ids = await faultIds(page);
    expect(ids).toContain('hvac05_substitute_valve_van');
    expect(ids).not.toContain('hvac05_temp_climbing');
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

const rip = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-05&location=1&role=${role}`;

test('config-driven: HVAC-05 repair-in-progress activates (ethics, no single root)', async ({ page }) => {
    await page.goto(rip('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /repair-in-progress_target\.svg$/);
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['hvac05_compressor_strain', 'hvac05_inspector_prior_flag', 'hvac05_product_temp_12c']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
});

test('config-driven: HVAC-05 repair role split — recorder gets the blank report', async ({ page }) => {
    await page.goto(rip('recorder'));
    await waitActive(page);
    const ids = await faultIds(page);
    expect(ids).toContain('hvac05_service_report_blank');
    expect(ids).not.toContain('hvac05_catering_contract');
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

const srv6 = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-06&location=0&role=${role}`;

test('config-driven: HVAC-06 server room activates (multi-team convergence, no single root)', async ({ page }) => {
    await page.goto(srv6('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /06_server-room_target\.svg$/);
    // navigator sees the shared cable-tray conflict + the navigator-only CFD thermal readout;
    // NOT the narrator cost sheet, recorder load plate or critic PUE clause.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['hvac06_cable_tray_crossing', 'hvac06_cfd_thermal_data']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
    // the shared cable-tray conflict is drawn with the new airflow primitive
    const anim = await page.evaluate(() =>
        window.AROverlay._state.faults.find((f) => f.id === 'hvac06_cable_tray_crossing').anim);
    expect(anim).toBe('airflow');
});

test('config-driven: HVAC-06 role split — critic gets the PUE clause, not the navigator CFD data', async ({ page }) => {
    await page.goto(srv6('critic'));
    await waitActive(page);
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['hvac06_cable_tray_crossing', 'hvac06_pue_penalty_clause']);
    expect(ids).not.toContain('hvac06_cfd_thermal_data');
    // hotspots match the role's fault set and remain tappable
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

const elec6 = (role) => `/scene-viewer.html?scenario=hvac-refrigeration-06&location=1&role=${role}`;

test('config-driven: HVAC-06 electrical room activates (multi-team convergence, no single root)', async ({ page }) => {
    await page.goto(elec6('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /06_electrical-room_target\.svg$/);
    // navigator sees the shared pipe/clearance conflict + the navigator-only CFD duct results;
    // NOT the narrator budget email, recorder schedule or critic PUE forecast.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['hvac06_duct_modification_results', 'hvac06_pipe_route_conflict']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
    // the shared conflict is drawn with the electrical primitive (water over live switchgear)
    const anim = await page.evaluate(() =>
        window.AROverlay._state.faults.find((f) => f.id === 'hvac06_pipe_route_conflict').anim);
    expect(anim).toBe('electrical');
});

test('config-driven: HVAC-06 electrical room role split — critic gets the PUE forecast, not the navigator CFD data', async ({ page }) => {
    await page.goto(elec6('critic'));
    await waitActive(page);
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['hvac06_hybrid_pue_projection', 'hvac06_pipe_route_conflict']);
    expect(ids).not.toContain('hvac06_duct_modification_results');
    // hotspots match the role's fault set and remain tappable
    await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
});

const vip2 = (role) => `/scene-viewer.html?scenario=tourism-01&location=1&role=${role}`;

test('config-driven: TOURISM-01 Loc 1 room-status board activates (collaborative jigsaw, no single root)', async ({ page }) => {
    await page.goto(vip2('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-01_tourism_01_loc2_target\.svg$/);
    // navigator sees the shared blocked-room conflict + the floor-5 sea-view availability;
    // NOT the recorder/critic standard rooms, the narrator/critic floor-4 trade-off, or the VIP flag.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['sea_view_availability', 'vip_room_blocked']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
});

test('config-driven: TOURISM-01 Loc 1 role split — narrator gets the VIP flag + floor-4 trade-off, recorder gets the inventory', async ({ page }) => {
    // 2 full navigations — see the TOURISM-05 Loc 1 role-split note. Measured
    // at ~25s per load in a sandbox that cannot reach the CDN, so two do not
    // fit the default budget either. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    // narrator holds the guest-facing requirements: the narrator-only VIP special-request flag.
    await page.goto(vip2('narrator'));
    await waitActive(page);
    const nar = (await faultIds(page)).sort();
    expect(nar).toEqual(['lower_floor_tradeoff', 'vip_room_blocked', 'vip_special_request']);
    expect(nar).not.toContain('sea_view_availability');

    // recorder holds the room chart: sea-view + standard inventory, not the narrator-only flag.
    await page.goto(vip2('recorder'));
    await waitActive(page);
    const rec = (await faultIds(page)).sort();
    expect(rec).toEqual(['sea_view_availability', 'standard_rooms_free', 'vip_room_blocked']);
    expect(rec).not.toContain('vip_special_request');
    await expect(page.locator('.arov-hotspot')).toHaveCount(rec.length);
});

const conf2 = (role) => `/scene-viewer.html?scenario=tourism-02&location=1&role=${role}`;

test('config-driven: TOURISM-02 Loc 1 root-cause corkboard activates (evidence jigsaw, no single root)', async ({ page }) => {
    await page.goto(conf2('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-02_tourism_02_loc2_target\.svg$/);
    // navigator sees the shared contract comparison + the missing Athena room + the staffing-cut memo;
    // NOT the narrator/recorder Elena timeline or the critic/recorder Wi-Fi card.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['contract_vs_delivery_comparison', 'missing_breakout_room', 'staffing_budget_cut_memo']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
});

test('config-driven: TOURISM-02 Loc 1 role split — narrator gets Elena timeline, critic gets the Wi-Fi mismatch', async ({ page }) => {
    // 2 full navigations — see the TOURISM-05 Loc 1 role-split note. Measured
    // at ~25s per load in a sandbox that cannot reach the CDN, so two do not
    // fit the default budget either. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    // narrator: shared contract comparison + Elena's escalation timeline (no Wi-Fi / breakout / memo).
    await page.goto(conf2('narrator'));
    await waitActive(page);
    const nar = (await faultIds(page)).sort();
    expect(nar).toEqual(['contract_vs_delivery_comparison', 'elena_personal_timeline']);
    expect(nar).not.toContain('wifi_network_mismatch');

    // critic: shared contract + the missing Athena room + the Wi-Fi network mismatch.
    await page.goto(conf2('critic'));
    await waitActive(page);
    const crit = (await faultIds(page)).sort();
    expect(crit).toEqual(['contract_vs_delivery_comparison', 'missing_breakout_room', 'wifi_network_mismatch']);
    expect(crit).not.toContain('staffing_budget_cut_memo');
    await expect(page.locator('.arov-hotspot')).toHaveCount(crit.length);
});

const vip1 = (role) => `/scene-viewer.html?scenario=tourism-01&location=0&role=${role}`;

test('config-driven: TOURISM-01 VIP check-in activates (collaborative jigsaw, no single root)', async ({ page }) => {
    await page.goto(vip1('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-01_tourism_01_loc1_target\.svg$/);
    // navigator sees the shared PMS room conflict + the arrivals-log entry + the call bell;
    // NOT the recorder/critic passport or the recorder-only key-card dispenser.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['arrivals_log_entry', 'call_bell_unused', 'pms_room_conflict']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
});

test('config-driven: TOURISM-01 role split — every role gets a 3-observation slice', async ({ page }) => {
    // 2 full navigations — see the TOURISM-05 Loc 1 role-split note. Measured
    // at ~25s per load in a sandbox that cannot reach the CDN, so two do not
    // fit the default budget either. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    // narrator holds the guest-facing protocol: the shared PMS conflict + the
    // passport + the key-card dispenser (a 1-observation slice was a broken jigsaw).
    await page.goto(vip1('narrator'));
    await waitActive(page);
    const nar = (await faultIds(page)).sort();
    expect(nar).toEqual(['keycard_dispenser_ready', 'passport_verification', 'pms_room_conflict']);

    // recorder holds the desk paperwork: arrivals log + dispenser + the shared conflict.
    await page.goto(vip1('recorder'));
    await waitActive(page);
    const rec = (await faultIds(page)).sort();
    expect(rec).toEqual(['arrivals_log_entry', 'keycard_dispenser_ready', 'pms_room_conflict']);
    expect(rec).not.toContain('call_bell_unused');
    await expect(page.locator('.arov-hotspot')).toHaveCount(rec.length);
});

const conf1 = (role) => `/scene-viewer.html?scenario=tourism-02&location=0&role=${role}`;

test('config-driven: TOURISM-02 Loc 0 complaint-analysis desk activates (evidence jigsaw, no single root)', async ({ page }) => {
    await page.goto(conf1('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-02_tourism_02_loc1_target\.svg$/);
    // navigator sees the shared contract + the AV-downgrade + the projector-failure log;
    // NOT the narrator/recorder coffee delay or the critic/narrator feedback score.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['av_technician_downgrade', 'contract_premium_package', 'projector_failure_log']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
});

test('config-driven: TOURISM-02 Loc 0 role split — narrator gets the coffee delay + feedback score, not the AV/projector logs', async ({ page }) => {
    await page.goto(conf1('narrator'));
    await waitActive(page);
    const nar = (await faultIds(page)).sort();
    expect(nar).toEqual(['coffee_break_delay_log', 'contract_premium_package', 'feedback_satisfaction_score']);
    expect(nar).not.toContain('av_technician_downgrade');
    expect(nar).not.toContain('projector_failure_log');
    await expect(page.locator('.arov-hotspot')).toHaveCount(nar.length);
});

const mystery3 = (role) => `/scene-viewer.html?scenario=tourism-03&location=0&role=${role}`;

test('config-driven: TOURISM-03 Loc 0 missing-valuables room activates (mystery jigsaw, no single root)', async ({ page }) => {
    await page.goto(mystery3('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-03_tourism_03_loc1_target\.svg$/);
    // navigator sees the shared nightstand + the navigator-only 07:00 checklist;
    // NOT the narrator/recorder housekeeping card, the critic access log, or the recorder/critic statement.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['nightstand_items_missing', 'vip_inspection_checklist']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
});

test('config-driven: TOURISM-03 Loc 0 role split — recorder gets the card + statement, critic gets the access log + statement', async ({ page }) => {
    // 2 full navigations — see the TOURISM-05 Loc 1 role-split note. Measured
    // at ~25s per load in a sandbox that cannot reach the CDN, so two do not
    // fit the default budget either. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    // recorder: shared nightstand + the housekeeping card + the guest statement.
    await page.goto(mystery3('recorder'));
    await waitActive(page);
    const rec = (await faultIds(page)).sort();
    expect(rec).toEqual(['guest_statement', 'housekeeping_service_card', 'nightstand_items_missing']);
    expect(rec).not.toContain('keycard_audit_trail');

    // critic: shared nightstand + the door access log + the guest statement (not the housekeeping card).
    await page.goto(mystery3('critic'));
    await waitActive(page);
    const crit = (await faultIds(page)).sort();
    expect(crit).toEqual(['guest_statement', 'keycard_audit_trail', 'nightstand_items_missing']);
    expect(crit).not.toContain('housekeeping_service_card');
    await expect(page.locator('.arov-hotspot')).toHaveCount(crit.length);
});

const resolve3 = (role) => `/scene-viewer.html?scenario=tourism-03&location=1&role=${role}`;

test('config-driven: TOURISM-03 Loc 1 security office activates (resolution jigsaw, no single root)', async ({ page }) => {
    await page.goto(resolve3('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-03_tourism_03_loc2_target\.svg$/);
    // navigator sees the shared CCTV notice + the footage gap + the excursion record;
    // NOT the narrator-only desk note or the recorder-only call-log entry.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['cctv_maintenance_tag', 'excursion_departure_record', 'footage_gap_analysis']);
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
});

test('config-driven: TOURISM-03 Loc 1 role split — recorder gets the call-log entry, narrator gets the desk note', async ({ page }) => {
    // 2 full navigations — see the TOURISM-05 Loc 1 role-split note. Measured
    // at ~25s per load in a sandbox that cannot reach the CDN, so two do not
    // fit the default budget either. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    // recorder: shared CCTV notice + the "technical assistance" call-log entry only.
    await page.goto(resolve3('recorder'));
    await waitActive(page);
    const rec = (await faultIds(page)).sort();
    expect(rec).toEqual(['cctv_maintenance_tag', 'pms_safe_reset_call']);
    expect(rec).not.toContain('footage_gap_analysis');

    // narrator: shared CCTV notice + the handwritten desk note only.
    await page.goto(resolve3('narrator'));
    await waitActive(page);
    const nar = (await faultIds(page)).sort();
    expect(nar).toEqual(['cctv_maintenance_tag', 'handwritten_desk_note']);
    expect(nar).not.toContain('pms_safe_reset_call');
    await expect(page.locator('.arov-hotspot')).toHaveCount(nar.length);
});

const handover4 = (role) => `/scene-viewer.html?scenario=tourism-04&location=0&role=${role}`;

test('config-driven: TOURISM-04 Loc 0 reservations handover activates (collaborative jigsaw, no single root)', async ({ page }) => {
    await page.goto(handover4('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-04_tourism_04_loc1_target\.svg$/);
    // navigator sees the shared live system + the Oct wedding + the VIP-record transfer;
    // NOT the recorder/critic Nov corporate retreat.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['tour04_booking_system', 'tour04_loyalty_records', 'tour04_wedding_oct']);
    expect(ids).not.toContain('tour04_corporate_nov');
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
    // the shared system anchor is info-status, drawn with the mark reticle
    const sys = await page.evaluate(() =>
        window.AROverlay._state.faults.find((f) => f.id === 'tour04_booking_system'));
    expect(sys.anim).toBe('mark');
    expect(sys.status).toBe('info');
});

test('config-driven: TOURISM-04 Loc 0 role split — narrator gets the Oct wedding, recorder gets the Nov retreat', async ({ page }) => {
    // 2 full navigations — see the TOURISM-05 Loc 1 role-split note. Measured
    // at ~25s per load in a sandbox that cannot reach the CDN, so two do not
    // fit the default budget either. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    // narrator: shared live system + the Oct wedding (no Nov retreat, no VIP folder).
    await page.goto(handover4('narrator'));
    await waitActive(page);
    const nar = (await faultIds(page)).sort();
    expect(nar).toEqual(['tour04_booking_system', 'tour04_wedding_oct']);
    expect(nar).not.toContain('tour04_corporate_nov');

    // recorder: shared live system + the Nov corporate retreat (not the navigator/narrator wedding).
    await page.goto(handover4('recorder'));
    await waitActive(page);
    const rec = (await faultIds(page)).sort();
    expect(rec).toEqual(['tour04_booking_system', 'tour04_corporate_nov']);
    expect(rec).not.toContain('tour04_wedding_oct');
    await expect(page.locator('.arov-hotspot')).toHaveCount(rec.length);
});

const handover4b = (role) => `/scene-viewer.html?scenario=tourism-04&location=1&role=${role}`;

test('config-driven: TOURISM-04 Loc 1 housekeeping/F&B handover activates (collaborative jigsaw, no single root)', async ({ page }) => {
    await page.goto(handover4b('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-04_tourism_04_loc2_target\.svg$/);
    // navigator sees the shared flagged-rooms report + the pool deadline + the supplier renewals;
    // NOT the narrator/recorder winter-menu approval.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['tour04_flagged_rooms', 'tour04_pool_winterize', 'tour04_supplier_contracts']);
    expect(ids).not.toContain('tour04_winter_menu');
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
    // the shared flagged-rooms report is beacon-status, drawn with the mark reticle
    const shared = await page.evaluate(() =>
        window.AROverlay._state.faults.find((f) => f.id === 'tour04_flagged_rooms'));
    expect(shared.anim).toBe('mark');
    expect(shared.status).toBe('beacon');
});

test('config-driven: TOURISM-04 Loc 1 role split — narrator gets the winter menu, critic gets the pool deadline', async ({ page }) => {
    // 2 full navigations — see the TOURISM-05 Loc 1 role-split note. Measured
    // at ~25s per load in a sandbox that cannot reach the CDN, so two do not
    // fit the default budget either. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    // narrator: shared flagged-rooms report + the pending winter-menu approval (no pool / supplier).
    await page.goto(handover4b('narrator'));
    await waitActive(page);
    const nar = (await faultIds(page)).sort();
    expect(nar).toEqual(['tour04_flagged_rooms', 'tour04_winter_menu']);
    expect(nar).not.toContain('tour04_pool_winterize');

    // critic: shared flagged-rooms report + the pool-winterize deadline (not the menu / supplier).
    await page.goto(handover4b('critic'));
    await waitActive(page);
    const crit = (await faultIds(page)).sort();
    expect(crit).toEqual(['tour04_flagged_rooms', 'tour04_pool_winterize']);
    expect(crit).not.toContain('tour04_winter_menu');
    await expect(page.locator('.arov-hotspot')).toHaveCount(crit.length);
});

const crisis5 = (role) => `/scene-viewer.html?scenario=tourism-05&location=0&role=${role}`;

test('config-driven: TOURISM-05 Loc 0 double-booking crisis desk activates (collaborative jigsaw, no single root)', async ({ page }) => {
    await page.goto(crisis5('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-05_tourism_05_loc1_target\.svg$/);
    // navigator sees the shared PMS error + the honeymoon printout + the arrival timeline;
    // NOT the recorder/critic occupancy board or the narrator/critic VIP badge.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['tour05_arrival_timeline', 'tour05_honeymoon_reservation', 'tour05_pms_error_screen']);
    expect(ids).not.toContain('tour05_occupancy_board');
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
    // the shared PMS alert is the danger-status anchor, drawn with the mark reticle
    const pms = await page.evaluate(() =>
        window.AROverlay._state.faults.find((f) => f.id === 'tour05_pms_error_screen'));
    expect(pms.anim).toBe('mark');
    expect(pms.status).toBe('danger');
});

test('config-driven: TOURISM-05 Loc 0 role split — navigator gets the honeymoon, recorder gets the occupancy board', async ({ page }) => {
    // 2 full navigations — see the TOURISM-05 Loc 1 role-split note. Measured
    // at ~25s per load in a sandbox that cannot reach the CDN, so two do not
    // fit the default budget either. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    // recorder: shared PMS error + the 100% occupancy board (no honeymoon / VIP / timeline).
    await page.goto(crisis5('recorder'));
    await waitActive(page);
    const rec = (await faultIds(page)).sort();
    expect(rec).toEqual(['tour05_occupancy_board', 'tour05_pms_error_screen']);
    expect(rec).not.toContain('tour05_honeymoon_reservation');

    // critic: shared PMS error + the occupancy board + the VIP badge (not the honeymoon / timeline).
    await page.goto(crisis5('critic'));
    await waitActive(page);
    const crit = (await faultIds(page)).sort();
    expect(crit).toEqual(['tour05_occupancy_board', 'tour05_pms_error_screen', 'tour05_vip_loyalty_flag']);
    expect(crit).not.toContain('tour05_arrival_timeline');
    await expect(page.locator('.arov-hotspot')).toHaveCount(crit.length);
});

const decision5 = (role) => `/scene-viewer.html?scenario=tourism-05&location=1&role=${role}`;

test('config-driven: TOURISM-05 Loc 1 decision office activates (collaborative jigsaw, no single root)', async ({ page }) => {
    await page.goto(decision5('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-05_tourism_05_loc2_target\.svg$/);
    // navigator sees the shared partner-capacity shortfall + the villa map + the cost table;
    // NOT the recorder/critic mobility note or the narrator-only review trend.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['tour05_cost_comparison', 'tour05_partner_capacity_update', 'tour05_villa_location_map']);
    expect(ids).not.toContain('tour05_mobility_note');
    expect(ids).not.toContain('tour05_online_review_risk');
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
    // the shared partner-capacity shortfall is the danger-status anchor, drawn with the mark reticle
    const partner = await page.evaluate(() =>
        window.AROverlay._state.faults.find((f) => f.id === 'tour05_partner_capacity_update'));
    expect(partner.anim).toBe('mark');
    expect(partner.status).toBe('danger');
});

test('config-driven: TOURISM-05 Loc 1 role split — recorder gets the mobility note, narrator gets the review trend', async ({ page }) => {
    // 3 full navigations: in a network-restricted sandbox each page load stalls
    // ~13s on the external CDN <script>s before onload, so the default 30s
    // budget can't fit three of them. Harmless where the CDN is reachable.
    test.setTimeout(90_000);
    // recorder: shared partner shortfall + the accessibility note (no villa map / cost / review trend).
    await page.goto(decision5('recorder'));
    await waitActive(page);
    const rec = (await faultIds(page)).sort();
    expect(rec).toEqual(['tour05_mobility_note', 'tour05_partner_capacity_update']);
    expect(rec).not.toContain('tour05_cost_comparison');

    // narrator: shared partner shortfall + the villa map + the online-review trend (narrator-exclusive).
    await page.goto(decision5('narrator'));
    await waitActive(page);
    const narr = (await faultIds(page)).sort();
    expect(narr).toEqual(['tour05_online_review_risk', 'tour05_partner_capacity_update', 'tour05_villa_location_map']);
    expect(narr).not.toContain('tour05_mobility_note');

    // critic: shared partner shortfall + the accessibility note + the cost table (not the villa map / review).
    await page.goto(decision5('critic'));
    await waitActive(page);
    const crit = (await faultIds(page)).sort();
    expect(crit).toEqual(['tour05_cost_comparison', 'tour05_mobility_note', 'tour05_partner_capacity_update']);
    expect(crit).not.toContain('tour05_online_review_risk');
    await expect(page.locator('.arov-hotspot')).toHaveCount(crit.length);
});

const briefings6 = (role) => `/scene-viewer.html?scenario=tourism-06&location=0&role=${role}`;

test('config-driven: TOURISM-06 Loc 0 initial-briefings prep desk activates (multi-team convergence, no single root)', async ({ page }) => {
    await page.goto(briefings6('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-06_tourism_06_loc1_target\.svg$/);
    // navigator sees the shared master schedule + the kitchen-capacity clash;
    // NOT the narrator dietary sheet, recorder noise ordinance or critic insurance cert.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['tour06_festival_master_schedule', 'tour06_kitchen_capacity_clash']);
    expect(ids).not.toContain('tour06_dietary_conflicts');
    expect(ids).not.toContain('tour06_insurance_liability_gap');
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
    // the shared master schedule is the amber (beacon) convergence anchor, drawn with the mark reticle
    const sched = await page.evaluate(() =>
        window.AROverlay._state.faults.find((f) => f.id === 'tour06_festival_master_schedule'));
    expect(sched.anim).toBe('mark');
    expect(sched.status).toBe('beacon');
    // the kitchen-capacity clash is the navigator-exclusive hard blocker (danger)
    const kitchen = await page.evaluate(() =>
        window.AROverlay._state.faults.find((f) => f.id === 'tour06_kitchen_capacity_clash'));
    expect(kitchen.status).toBe('danger');
});

test('config-driven: TOURISM-06 Loc 0 role split — narrator gets the dietary sheet, critic gets the insurance cert', async ({ page }) => {
    // 3 full navigations — see the TOURISM-05 Loc 1 role-split note.
    test.setTimeout(90_000);
    // narrator: shared schedule + the chef dietary/cultural sheet (no kitchen / noise / insurance).
    await page.goto(briefings6('narrator'));
    await waitActive(page);
    const narr = (await faultIds(page)).sort();
    expect(narr).toEqual(['tour06_dietary_conflicts', 'tour06_festival_master_schedule']);
    expect(narr).not.toContain('tour06_kitchen_capacity_clash');

    // recorder: shared schedule + the municipal noise ordinance (recorder-exclusive).
    await page.goto(briefings6('recorder'));
    await waitActive(page);
    const rec = (await faultIds(page)).sort();
    expect(rec).toEqual(['tour06_festival_master_schedule', 'tour06_noise_ordinance']);
    expect(rec).not.toContain('tour06_insurance_liability_gap');

    // critic: shared schedule + the event insurance certificate (not the kitchen / dietary / noise).
    await page.goto(briefings6('critic'));
    await waitActive(page);
    const crit = (await faultIds(page)).sort();
    expect(crit).toEqual(['tour06_festival_master_schedule', 'tour06_insurance_liability_gap']);
    expect(crit).not.toContain('tour06_noise_ordinance');
    await expect(page.locator('.arov-hotspot')).toHaveCount(crit.length);
});

const negotiation6 = (role) => `/scene-viewer.html?scenario=tourism-06&location=1&role=${role}`;

test('config-driven: TOURISM-06 Loc 1 negotiation room activates (collaborative jigsaw, no single root)', async ({ page }) => {
    await page.goto(negotiation6('navigator'));
    await waitActive(page);
    await expect(page.locator('#scene-image')).toHaveAttribute('src', /tourism-06_tourism_06_loc2_target\.svg$/);
    // navigator sees the shared exclusivity demand + the rooftop revenue projection; not the other exclusives.
    const ids = (await faultIds(page)).sort();
    expect(ids).toEqual(['tour06_rooftop_exclusivity_demand', 'tour06_rooftop_revenue_loss']);
    expect(ids).not.toContain('tour06_sponsor_logo_clause');
    expect(ids).not.toContain('tour06_ballroom_capacity_limit');
    expect(await page.evaluate(() => window.AROverlay._state.hasRoot)).toBe(false);
    // the shared exclusivity-demand letter is the danger-status anchor, drawn with the mark reticle
    const demand = await page.evaluate(() =>
        window.AROverlay._state.faults.find((f) => f.id === 'tour06_rooftop_exclusivity_demand'));
    expect(demand.anim).toBe('mark');
    expect(demand.status).toBe('danger');
});

test('config-driven: TOURISM-06 Loc 1 role split — each role gets the shared demand + one exclusive slice', async ({ page }) => {
    // 3 full navigations — see the TOURISM-05 Loc 1 role-split note.
    test.setTimeout(90_000);
    // narrator: shared demand + the sponsor branding clause (not the revenue / terrace / ballroom).
    await page.goto(negotiation6('narrator'));
    await waitActive(page);
    const narr = (await faultIds(page)).sort();
    expect(narr).toEqual(['tour06_rooftop_exclusivity_demand', 'tour06_sponsor_logo_clause']);
    expect(narr).not.toContain('tour06_rooftop_revenue_loss');

    // recorder: shared demand + the pool-terrace double-booking.
    await page.goto(negotiation6('recorder'));
    await waitActive(page);
    const rec = (await faultIds(page)).sort();
    expect(rec).toEqual(['tour06_rooftop_exclusivity_demand', 'tour06_terrace_double_booking']);

    // critic: shared demand + the ballroom fire-safety capacity limit (danger-status).
    await page.goto(negotiation6('critic'));
    await waitActive(page);
    const crit = (await faultIds(page)).sort();
    expect(crit).toEqual(['tour06_ballroom_capacity_limit', 'tour06_rooftop_exclusivity_demand']);
    expect(crit).not.toContain('tour06_sponsor_logo_clause');
    const ballroom = await page.evaluate(() =>
        window.AROverlay._state.faults.find((f) => f.id === 'tour06_ballroom_capacity_limit'));
    expect(ballroom.status).toBe('danger');
    await expect(page.locator('.arov-hotspot')).toHaveCount(crit.length);
});

test('pinning a hotspot shows ONLY that fault\'s augmentation (no bleed from earlier beats)', async ({ page }) => {
    // Manual-QA regression: on the Walk-in Cooler, tapping ring №3 (defrost
    // timer) also displayed №2's fan/ice and №1's gauge — the pin seek lands
    // mid-beat, PAST the earlier faults' windows, and the cumulative reveal
    // kept them painted. A pinned fault must render alone.
    await page.goto(gated('navigator'));
    await waitActive(page);
    // settle past the intro deterministically (paused) so rings are tappable
    await page.evaluate(() => window.AROverlay._seek(window.AROverlay._state.duration / 2));

    const snapshot = () => page.evaluate(() => {
        const f = (id) => window.AROverlay._state.faults.find((x) => x.id === id);
        const ice = f('frost_on_evaporator'), tmr = f('defrost_timer_fault'), tmp = f('temp_display_warning');
        return {
            pinned: window.AROverlay._state.pinned,
            fan: Number(ice.dom.fan.getAttribute('opacity')),
            rpm: Number(ice.dom.rpm.style.opacity),
            crystal: Number(ice.dom.crystals[0].g.getAttribute('opacity')),
            timer: Number(tmr.dom.timer.style.opacity),
            gauge: Number(tmp.dom.gauge.style.opacity),
        };
    });

    expect((await snapshot()).pinned).toBe(null);

    // Tap ring №3 (defrost timer): only the timer chip may be visible.
    await page.locator('.arov-hotspot').nth(2).click();
    let o = await snapshot();
    expect(o.pinned).toBe('defrost_timer_fault');
    expect(o.timer).toBeGreaterThan(0.5);
    expect(o.fan).toBe(0);
    expect(o.rpm).toBe(0);
    expect(o.crystal).toBe(0);
    expect(o.gauge).toBe(0);

    // Tap ring №2 (frost/fan): focus switches — fan on, timer off.
    await page.locator('.arov-hotspot').nth(1).click();
    o = await snapshot();
    expect(o.pinned).toBe('frost_on_evaporator');
    expect(o.fan).toBeGreaterThan(0.5);
    expect(o.crystal).toBeGreaterThan(0.5);
    expect(o.timer).toBe(0);
    expect(o.gauge).toBe(0);
});

test('focused reveal: augmentations never stack — one per beat, none at the report beat', async ({ page }) => {
    // Field-QA regression (cognitive overload): the cumulative reveal kept every
    // augmentation painted once its beat had passed, so by the tour's end ALL
    // reticles/chips/heat-maps were on screen simultaneously — pinning or
    // un-pinning made no difference to the stack. A fault's augmentation must
    // be visible only during its own beat (or while pinned); at the report beat
    // only the rings, the CTA and the nudge remain.
    await page.goto(gated('navigator'));
    await waitActive(page);
    const snapshot = () => page.evaluate(() => {
        const f = (id) => window.AROverlay._state.faults.find((x) => x.id === id);
        const ice = f('frost_on_evaporator'), tmr = f('defrost_timer_fault'), tmp = f('temp_display_warning');
        return {
            fan: Number(ice.dom.fan.getAttribute('opacity')),
            timer: Number(tmr.dom.timer.style.opacity),
            gauge: Number(tmp.dom.gauge.style.opacity),
        };
    });

    // Mid-beat of fault №3 (timer), unpinned: ONLY the timer chip is painted —
    // №1's gauge and №2's fan no longer linger from their earlier beats.
    await page.evaluate(() => {
        const tmr = window.AROverlay._state.faults.find((x) => x.id === 'defrost_timer_fault');
        window.AROverlay._seek((tmr.t0 + tmr.t1) / 2);
    });
    let o = await snapshot();
    expect(o.timer).toBeGreaterThan(0.5);
    expect(o.fan).toBe(0);
    expect(o.gauge).toBe(0);

    // Report beat: nothing is painted; the rings carry the scene and the report
    // affordance lives in the findings band (the on-scene CTA is suppressed).
    await observeAll(page);
    await page.evaluate(() => window.AROverlay._seek(window.AROverlay._state.duration - 1));
    o = await snapshot();
    expect(o.timer).toBe(0);
    expect(o.fan).toBe(0);
    expect(o.gauge).toBe(0);
    await expect(page.locator('.arov-hotspot')).toHaveCount(3);
    await expect(page.locator('#fd-report')).toHaveClass(/ready/);
    await expect(page.locator('.arov-cta')).toHaveCSS('opacity', '0');
});

test('mark reticle hugs rectangular art: the alarm-timeline placard (w/h extents)', async ({ page }) => {
    // Manual-QA regression: the placard art is 200×160 at (80,280)→(280,440)
    // in the 1200×800 scene space, but the reticle was a SQUARE (anchor±r),
    // so its brackets floated 16px off the placard's top and bottom edges.
    // With rectangular extents (mark.w/mark.h) the bracket box must sit at
    // the art box + 4px breathing pad on every edge.
    await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-02&location=0&role=critic');
    await waitActive(page);
    const box = await page.evaluate(() => {
        const S = window.AROverlay._state;
        const f = S.faults.find((x) => x.id === 'alarm_timeline_placard');
        window.AROverlay._seek((f.t0 + f.t1) / 2);
        const bb = f.dom.markBr.getBBox();
        return { x: bb.x, y: bb.y, w: bb.width, h: bb.height };
    });
    expect(box.x).toBeCloseTo(76, 0);   // art 80  − 4 pad
    expect(box.y).toBeCloseTo(276, 0);  // art 280 − 4 pad
    expect(box.w).toBeCloseTo(208, 0);  // art 200 + 2×4
    expect(box.h).toBeCloseTo(168, 0);  // art 160 + 2×4
});

// The label a clue brings with it ("COVER: NONE") names what the student has to
// read. On a phone, with all of a station's clues shown (a class without
// separate information), the numbered rings came back onto it after the pass
// that moves them off, and a language switch left the wider Greek label where
// the English one had been. Fails without clearTagsOfRings() and without the
// layout in setLang(), passes with both (js/ar-overlay.js).
for (const [width, height] of [[390, 844], [360, 740], [1280, 800]]) {
    test(`no ring covers a clue's label at ${width} px, before and after a language switch`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        const covered = () => page.evaluate(() => {
            const S = window.AROverlay._state;
            const root = S.root.getBoundingClientRect();
            const rings = S.faults.map((f) => f.dom.hotspot.getBoundingClientRect())
                .map((r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }));
            return [...S.root.querySelectorAll('.arov-tag')].filter((t) => {
                const b = t.getBoundingClientRect();
                return b.left < root.left - 1 || b.right > root.right + 1 || rings.some((r) =>
                    Math.min(r.x + 20, b.right) - Math.max(r.x - 20, b.left) > 2 &&
                    Math.min(r.y + 20, b.bottom) - Math.max(r.y - 20, b.top) > 2);
            }).map((t) => t.textContent);
        });
        for (const location of [0, 1]) {
            await page.goto(`/scene-viewer.html?scenario=tourism-x1&location=${location}&role=recorder&condition=AR_SYMMETRIC&lang=en`);
            await waitActive(page);
            await expect(page.locator('.arov-hotspot')).toHaveCount(5);
            expect(await page.evaluate(() => window.AROverlay._state.root.querySelectorAll('.arov-tag').length)).toBeGreaterThan(2);
            await expect.poll(covered, `station ${location + 1}, English`).toEqual([]);
            await page.evaluate(() => window.AROverlay.setLang('el'));
            await expect.poll(covered, `station ${location + 1}, Greek`).toEqual([]);
        }
    });
}

// The web font comes with a stylesheet that never holds up the page, so on a
// first visit it arrives when the scene is already laid out, and its wider
// letters pushed "NO REFILL · 85 MIN" over the edge of the picture. Fails
// unless activate() watches the labels' own size, passes with it.
test('a web font that arrives late lays the labels out again', async ({ page }) => {
    let send;
    const late = new Promise((ok) => { send = ok; });
    await page.route(/fonts\.googleapis\.com/, async (route) => {
        await late;
        await route.fulfill({ contentType: 'text/css', body: '@font-face{font-family:"JetBrains Mono";font-weight:100 900;size-adjust:140%;' +
            'src:local("Liberation Mono"),local("DejaVu Sans Mono"),local("Courier New"),local("Menlo")}' });
    });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/scene-viewer.html?scenario=tourism-x1&location=0&role=recorder&condition=AR_SYMMETRIC&lang=en', { waitUntil: 'domcontentloaded' });
    await waitActive(page);
    const label = () => page.evaluate(() => {
        const S = window.AROverlay._state, root = S.root.getBoundingClientRect();
        const b = [...S.root.querySelectorAll('.arov-tag')].find((t) => /85 MIN/.test(t.textContent)).getBoundingClientRect();
        return { width: Math.round(b.width), inside: b.left >= root.left && b.right <= root.right };
    });
    const before = await label();
    expect(before.inside).toBe(true);
    send();
    await expect.poll(async () => (await label()).width).toBeGreaterThan(before.width + 20);
    await expect.poll(async () => (await label()).inside).toBe(true);
});

// The same for the panel under the picture, in a browser that sends no event
// for a late font, as Safari: the wider question pushed the two calls below
// the panel's edge, and they stayed there until the next tap. Fails without
// the ResizeObserver in Findings.boot(), passes with it.
test('a web font that arrives late leaves the two calls in sight', async ({ page }) => {
    let send;
    const late = new Promise((ok) => { send = ok; });
    await page.route(/fonts\.googleapis\.com/, async (route) => {
        await late;
        await route.fulfill({ contentType: 'text/css', body: ['Newsreader', 'Commissioner', 'JetBrains Mono'].map((name) =>
            `@font-face{font-family:"${name}";font-weight:100 900;size-adjust:125%;` +
            'src:local("Liberation Sans"),local("DejaVu Sans"),local("Arial"),local("Helvetica")}').join('') });
    });
    await page.addInitScript(() => {
        const add = document.fonts.addEventListener;
        document.fonts.addEventListener = function (type, ...rest) { if (type !== 'loadingdone') add.call(this, type, ...rest); };
    });
    await page.setViewportSize({ width: 390, height: 640 });
    await page.goto('/scene-viewer.html?scenario=tourism-x1&location=0&role=navigator&condition=AR_SYMMETRIC&lang=el', { waitUntil: 'domcontentloaded' });
    await waitActive(page);
    await page.evaluate(() => {
        // The guide's next line would fit the panel again: its slot goes unwatched.
        const dock = document.getElementById('cam-guide-dock');
        dock.replaceWith(dock.cloneNode(true));
        window.AROverlay._state.faults[0].dom.hotspot.click();
    });
    const calls = () => page.evaluate(() => {
        const panel = document.getElementById('inspection-findings').getBoundingClientRect();
        const opts = document.getElementById('fd-opts').getBoundingClientRect();
        return { inside: opts.height > 0 && opts.bottom <= panel.bottom, badge: document.getElementById('location-badge').getBoundingClientRect().width };
    });
    await expect.poll(async () => (await calls()).inside).toBe(true);
    const before = await calls();
    send();
    await expect.poll(async () => (await calls()).badge).toBeGreaterThan(before.badge + 5);
    await expect.poll(async () => (await calls()).inside).toBe(true);
});

test('the header keeps its height when the last finding is logged, at every phone width', async ({ page }) => {
    // The tick and the bold face of the last finding made the station's line
    // about 20 px longer, so on phones of 366 to 384 px in Greek and of 344 to
    // 360 px in English the count went to a second row and the scene moved down
    // 16 px under the student's finger. Fails with the tick beside the count,
    // passes with the tick in the place of the dot.
    // Until 2 January 2027 the count's own length changed too, by up to 2.5 px
    // with the width of its digits, and the scene still moved on one or two
    // widths (346 px in English, 365 px in Greek on one machine).
    for (const lang of ['el', 'en']) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`/scene-viewer.html?scenario=tourism-x1&location=1&role=recorder&condition=AR_SYMMETRIC&lang=${lang}`);
        await waitActive(page);
        await expect(page.locator('#obs-count')).toContainText('0/5');
        await page.evaluate(() => document.fonts.ready);
        const heights = async () => {
            const out = [];
            for (const width of [344, 353, 360, 366, 375, 384, 390, 412]) {
                await page.setViewportSize({ width, height: 844 });
                out.push(await page.evaluate(() => document.querySelector('.ar-header').getBoundingClientRect().height));
            }
            return out;
        };
        const before = await heights();
        const lengths = await page.evaluate(() => {
            const count = document.getElementById('obs-count');
            const now = () => `${count.textContent.split(' ')[1]}: ${count.getBoundingClientRect().width.toFixed(1)}`;
            return [now(), ...window.AROverlay._state.faults.map((f) => {
                document.querySelector(`.scene-hotspot[data-hotspot-id="${f.id}"]`).click();
                return now();
            })];
        });
        const room = lengths[0].split(' ')[1];
        expect(lengths, lang).toEqual([0, 1, 2, 3, 4, 5].map((n) => `${n}/5: ${room}`));
        await observeAll(page);
        await expect(page.locator('#obs-count')).toHaveClass(/complete/);
        expect(await heights(), lang).toEqual(before);
        await expect(page.locator('.ar-meta-sep .micon-check')).toBeVisible();
    }
});

test('pinning keeps a looping augmentation animating — and survives repeated taps', async ({ page }) => {
    // Field regression (2026-06): tapping a ring froze the augmentation on one
    // frame. For oscillating primitives (the electrical bolts here) that frame
    // landed on the invisible trough, so the thunder looked dead — and tapping
    // again never revived it. A pinned fault must keep its motion alive.
    await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-06&location=1&role=navigator');
    await waitActive(page);
    const elecId = await page.evaluate(() =>
        (window.AROverlay._state.faults.find((f) => f.anim === 'electrical') || {}).id);
    expect(elecId).toBeTruthy();

    // WAIT FOR THE SCAN-IN TO SETTLE BEFORE TOUCHING ANYTHING, and the reason is
    // the whole history of the last assertion in the test.
    //
    // unpin() has two correct branches, keyed on S.settled: a settled scene
    // repaints its static end-frame and PARKS the loop; a scene still mid-tour
    // resumes the auto-tour with the loop LIVE. Which branch applies here was
    // never pinned down, so it depended on how long the page happened to take to
    // load — and each version of the assertion only held in one environment. It
    // required a live loop (correct on a fast load, where the scene has not
    // settled) and failed locally; then it required a parked loop (correct on a
    // slow load) and failed in CI, where `settled` came back false.
    //
    // Neither reading was wrong about the code. Both were wrong to assume a
    // state the test never established.
    //
    // Worse, the state is unreachable once tapping starts: loop() returns inside
    // its `if (S.pinned)` branch BEFORE the settle check, so a scene that is
    // pinned early can never settle at all. The intro is 6s (INTRO_END), so a
    // fast load reaches the first pin well inside it and stays unsettled for the
    // rest of the test, while a slow load has already passed it.
    //
    // Waiting here makes the state deterministic everywhere, and it is also the
    // realistic case: a student taps rings after the scan-in has played, not
    // during it.
    await expect
        .poll(() => page.evaluate(() => !!window.AROverlay._state.settled), { timeout: 25000 })
        .toBe(true);

    // The bolt opacity is quantised (0.08 ↔ 1), so a short sample can land
    // inside one phase. Sample across ~600ms and count distinct values: a live
    // flicker visits both, a frozen frame stays on one.
    const pinnedAnimates = () => page.evaluate(async (fid) => {
        const S = window.AROverlay._state;
        const f = S.faults.find((x) => x.id === fid);
        if (S.pinned !== fid) f.dom.hotspot.click();           // pin
        const seen = new Set();
        for (let i = 0; i < 22; i++) {
            f.dom.bolts.forEach((bo) => seen.add(+(+bo.el.getAttribute('opacity')).toFixed(2)));
            await new Promise((r) => setTimeout(r, 30));
        }
        const elecOpacity = parseFloat(f.dom.elec.getAttribute('opacity') || '0');
        return { pinned: S.pinned === fid, distinctBoltOpacities: seen.size, elecOpacity };
    }, elecId);

    // First pin: box visible AND the SVG layer keeps changing (bolts flicker).
    let o = await pinnedAnimates();
    expect(o.pinned).toBe(true);
    expect(o.elecOpacity).toBeGreaterThan(0.5);
    expect(o.distinctBoltOpacities).toBeGreaterThan(1);

    // Hammer the ring (the user's "repeated times of clicking"): 13 toggles
    // leaves it pinned again, and it must STILL animate — no dead state.
    await page.evaluate(async (fid) => {
        const f = window.AROverlay._state.faults.find((x) => x.id === fid);
        for (let i = 0; i < 13; i++) { f.dom.hotspot.click(); await new Promise((r) => setTimeout(r, 25)); }
    }, elecId);
    o = await pinnedAnimates();
    expect(o.pinned).toBe(true);
    expect(o.distinctBoltOpacities).toBeGreaterThan(1);
    expect(o.elecOpacity).toBeGreaterThan(0.5);

    // Tapping the same ring again un-pins. The scene is SETTLED — established by
    // the poll at the top of the test, not assumed — so unpin() takes its
    // settled branch: repaint the static end-frame and park the loop. The rings
    // pulse in CSS from here; nothing re-animates in the background.
    //
    // What matters is that the frame is REPAINTED rather than left on the
    // pin-focused one, since a stale pinned frame leaves one fault's
    // augmentation burnt over the settled scene. Measured on the test scene: the
    // settled frame draws no augmentations (electrical layer at opacity 0) and
    // pinning drives that layer to 1, so it dropping back to 0 is direct
    // evidence the repaint happened — the same value the pinned assertions above
    // already rely on. The rings stay visible throughout; asserted anyway, since
    // an un-pin that hid them would strand the student.
    await page.evaluate((fid) => window.AROverlay._state.faults.find((x) => x.id === fid).dom.hotspot.click(), elecId);
    const resumed = await page.evaluate(() => {
        const S = window.AROverlay._state;
        const f = S.faults.find((x) => x.anim === 'electrical');
        const shown = S.faults.filter((x) => {
            const h = x.dom && x.dom.hotspot;
            return h && h.getBoundingClientRect().width > 0
                && getComputedStyle(h).visibility !== 'hidden';
        }).length;
        return {
            pinned: S.pinned, raf: S.raf != null, settled: !!S.settled,
            elecOpacity: parseFloat((f && f.dom.elec.getAttribute('opacity')) || '0'),
            shown, total: S.faults.length
        };
    });
    expect(resumed.pinned).toBe(null);
    expect(resumed.settled).toBe(true);          // established by the poll, re-checked here
    expect(resumed.raf).toBe(false);             // parked, by design, for a settled scene
    expect(resumed.elecOpacity).toBeLessThan(0.05);  // focused reveal cleared, frame repainted
    expect(resumed.shown).toBe(resumed.total);   // every ring still there and tappable

    // And the parked loop is not a dead end: pinning again must still animate.
    // (Re-animation is what the old assertion was reaching for — "tapping
    // again never revived it" is the field bug — but it is a property of pin(),
    // which restarts the loop, not of unpin().)
    o = await pinnedAnimates();
    expect(o.pinned).toBe(true);
    expect(o.distinctBoltOpacities).toBeGreaterThan(1);
});

// ── AR_SYMMETRIC arm ─────────────────────────────────────────────────────────
// The symmetric condition's defining property is SAME INFO FOR EVERYONE: no
// role filtering. Regression for the blocker where the tracker demanded the
// FULL fault set ("0 / 5 observed") while only the role's ASYM subset of rings
// rendered — so N/N (and the report gate behind it) was unreachable for every
// student in that research arm.
const symmetric = (scenario, role) =>
    `/scene-viewer.html?scenario=${scenario}&location=0&role=${role}&condition=AR_SYMMETRIC`;

test('AR_SYMMETRIC: every role renders the COMPLETE ring set and it equals the required count', async ({ page }) => {
    // 4 full navigations — see the TOURISM-05 Loc 1 role-split note.
    test.setTimeout(120_000);
    for (const scenario of ['hvac-refrigeration-01', 'tourism-01']) {
        const seen = [];
        for (const role of ['navigator', 'critic']) {
            await page.goto(symmetric(scenario, role));
            await waitActive(page);
            const ids = (await faultIds(page)).sort();
            const state = await page.evaluate(() => window.ARHotspots.getObservationState());
            // Rendered rings == the fault set == the tracker's required total,
            // by construction (both derive from ARHotspots.visibleSubset).
            await expect(page.locator('.arov-hotspot')).toHaveCount(ids.length);
            expect(state.total).toBe(ids.length);
            await expect(page.locator('#obs-count')).toContainText(`0/${state.total}`);
            // The set is the location's COMPLETE authored set (both scenes ship 5),
            // including clues the role would NOT see under ASYM.
            expect(ids.length).toBe(5);
            seen.push(ids.join(','));
        }
        // …and identical across roles — the arm's defining property.
        expect(seen[0]).toBe(seen[1]);
    }
});

test('AR_SYMMETRIC: completion is reachable — judging every rendered ring reaches N/N and unlocks the report', async ({ page }) => {
    await page.goto(symmetric('hvac-refrigeration-01', 'navigator'));
    await waitActive(page);
    const n = (await faultIds(page)).length;
    expect(n).toBe(5); // the full set (navigator sees 3 under ASYM)
    await page.evaluate(() => window.AROverlay._seek(8)); // settle; rings tappable
    const rings = page.locator('.arov-hotspot');
    await expect(rings).toHaveCount(n);
    for (let i = 0; i < n; i++) {
        await rings.nth(i).click();  // focus the clue in the findings band
        await judgeFocused(page);    // make the call → marks it observed
    }
    await expect
        .poll(() => markedTotal(page))
        .toBe(n);
    await expect(page.locator('#obs-count')).toHaveClass(/complete/);
    await expect(page.locator('#obs-count')).toContainText(`${n}/${n}`);
    await expect(page.locator('#fd-report')).toHaveClass(/ready/);
});
