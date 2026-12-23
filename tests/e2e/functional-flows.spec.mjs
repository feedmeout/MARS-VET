/**
 * Functional-flow e2e for the interactive surfaces around the AR overlay that
 * the overlay spec doesn't cover: the observation tracker reaching COMPLETE +
 * the report CTA, the decision-point flow (trigger → choose → feedback →
 * continue), and the side panels (vocab / info / NPC agents).
 *
 * Runs against scene-viewer.html, which wires up decision-system.js and the
 * panels. The decision system loads the scenario's OWN authored decisionPoints
 * (hvac-refrigeration-01 owns `dp1_diagnosis_priority`), not the generic
 * built-in HVAC fallback set.
 */
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The backend is the in-page fake, with nobody signed in, as on a student's device.
test.use({ fakeFirebase: { user: null } });

const viewer = (role = 'navigator') =>
    `/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=${role}`;

const waitActive = (page) =>
    page.waitForFunction(
        () => !!(window.AROverlay && window.AROverlay._state && window.AROverlay._state.active),
        null, { timeout: 15000 });

// The Finding Builder now HIDES the target word (a real cloze), so the chip no
// longer reveals the answer. Derive the correct word from the scene data via the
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
// question on the card (the correct option is not always listed first).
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

// ── observation / report flow ───────────────────────────────────────────────
test('observation flow: judging every clue completes the tracker and reveals the report CTA', async ({ page }) => {
    await page.goto(viewer('navigator'));
    await waitActive(page);
    const n = await page.evaluate(() => window.AROverlay._state.faults.length);

    await page.evaluate(() => window.AROverlay._seek(7)); // past the intro; rings interactive
    const rings = page.locator('.arov-hotspot');
    await expect(rings).toHaveCount(n);
    // Option B: a ring tap FOCUSES the clue in the findings band; the card asks
    // the judgement first, and the correct call opens the Finding Builder below
    // it, where the correct word is what marks the clue observed.
    for (let i = 0; i < n; i++) {
        await rings.nth(i).click();
        // the clue's task shows directly (no zoom step)
        await makeCorrectCall(page);
        if (await page.locator('#fd-build.show').count()) await pickBuilderWord(page);
    }

    // every required observation logged
    await expect
        .poll(() => page.evaluate(() => window.ARHotspots.getObservationState().markedTotal))
        .toBeGreaterThanOrEqual(n);
    // the header's count turns to its complete state and reads N/N
    await expect(page.locator('#obs-count')).toHaveClass(/complete/);
    await expect(page.locator('#obs-count')).toContainText(`${n}/${n}`);

    // the report CTA (now in the findings band) is the report entry point
    await expect(page.locator('#fd-report')).toHaveClass(/ready/);
    await expect(page.locator('#fd-report-btn')).toHaveText(/Begin inspection report|αναφορά/i);
});

test('report entry: the band CTA navigates; the suppressed on-scene CTA is inert (no phantom redirect)', async ({ page }) => {
    // Regression for the "tapping a marker sometimes jumps to the report" bug:
    // the on-scene .arov-cta is hidden under suppressCallout but its button used
    // to keep pointer-events:auto — an invisible tap-catcher over the lower
    // scene that fired goToReport. And the band's own CTA used an inline
    // handler calling goToReport() while goToReport wasn't global, so it silently did
    // nothing. Lock both: phantom inert, band CTA works.
    await page.goto(viewer('navigator'));
    await waitActive(page);
    await page.evaluate(() => window.AROverlay._seek(8));
    // complete: mark each clue exactly once via its hidden .scene-hotspot
    await page.evaluate(() => {
        window.AROverlay._state.faults.forEach((f) => {
            const it = window.ARHotspots.getObservationState().items.find((x) => x.id === f.id);
            if (!(it && it.marked)) {
                const n = document.querySelector('.scene-hotspot[data-hotspot-id="' + f.id + '"]');
                if (n) n.click();
            }
        });
        // Each synthetic click also FOCUSES that clue in the findings band, and
        // the band deliberately withholds the docked report CTA while an
        // UNANSWERED clue is focused (the real flow can't hit that state — the
        // verdict that marks the final clue also makes it judged). Step back to
        // the idle picker, where completion alone unlocks the CTA.
        const back = document.getElementById('fd-back');
        if (back) back.click();
    });
    await expect(page.locator('#fd-report')).toHaveClass(/ready/);

    // 1) the on-scene CTA is present but inert: neither drawn nor clickable,
    //    and a click low on the scene, where it would sit, must NOT navigate.
    await expect(page.locator('.arov-cta')).toHaveCSS('opacity', '0');
    expect(await page.locator('.arov-cta button').evaluate((b) => getComputedStyle(b).pointerEvents)).toBe('none');
    const beforePhantom = page.url();
    await expect(page.locator('.arov-cta button')).toBeHidden();
    const sceneBox = await page.locator('#scene-image').boundingBox();
    await page.mouse.click(sceneBox.x + sceneBox.width / 2, sceneBox.y + sceneBox.height * 0.93);
    await page.waitForTimeout(300);   // a fixed wait on purpose: time for a redirect that must not come
    expect(page.url()).toBe(beforePhantom); // no phantom redirect

    // 2) the band CTA actually navigates to the report (goToReport is global).
    expect(await page.evaluate(() => typeof window.goToReport)).toBe('function');
    const btnBox = await page.locator('#fd-report-btn').boundingBox();
    await page.mouse.click(btnBox.x + btnBox.width / 2, btnBox.y + btnBox.height / 2);
    await expect(page).toHaveURL(/index\.html\?.*writing=1/);
});

// ── observation persistence: a guest resets, a logged-in student resumes ─────
// Observation state lives in ONE durable store (localStorage) so the teacher's
// "Reset sandbox" and the consent "delete my data" wipe (both localStorage,
// shared across same-origin tabs) reliably clear it. A guest gets a clean slate
// via the per-entry reset; a logged-in (consented) student resumes.
const logFirstClue = async (page) => {
    await page.evaluate(() => window.AROverlay._seek(7));
    await page.locator('.arov-hotspot').first().click();
    // the clue's task shows directly (no zoom step): the call, then the word
    await makeCorrectCall(page);
    await page.waitForSelector('#fd-build.show');
    await pickBuilderWord(page);
};

const obsKeyCounts = (page) => page.evaluate(() => {
    const re = /^(mvet:tapped:|marsvet:findings:)/;
    return {
        ls: Object.keys(localStorage).filter((k) => re.test(k)).length,
        ss: Object.keys(sessionStorage).filter((k) => re.test(k)).length,
    };
});

test('observation persistence: state is written to localStorage (the store the reset/clear paths wipe)', async ({ page }) => {
    await page.goto(viewer('navigator'));
    await waitActive(page);
    await logFirstClue(page);
    const c = await obsKeyCounts(page);
    expect(c.ls).toBeGreaterThan(0);   // durable, single store — reachable by Reset sandbox + delete-my-data
    expect(c.ss).toBe(0);              // not sessionStorage (a teacher reset in another tab couldn't reach it)
});

test('observation persistence: a logged-in (consented) student resumes across a re-entry', async ({ page }) => {
    // 2 full navigations — see the note in ar-overlay.spec.mjs on multi-navigation
    // budgets. Each load stalls on unreachable CDN <script>s before onload, so two
    // do not fit the default 30s. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    await page.addInitScript(() => {
        try { localStorage.setItem('marsvet_research_consent', JSON.stringify({ dataCollection: true })); } catch (e) {}
    });
    await page.goto(viewer('navigator'));
    await waitActive(page);
    await logFirstClue(page);
    expect(await page.evaluate(() => window.ARHotspots.getObservationState().markedTotal)).toBeGreaterThan(0);
    await page.goto(viewer('navigator'));   // re-enter the same scene
    await waitActive(page);
    expect(await page.evaluate(() => window.ARHotspots.getObservationState().markedTotal)).toBeGreaterThan(0); // durable resume
});

test('observation persistence: a guest re-entering a scene starts clean (no stale markers or report rows)', async ({ page }) => {
    // 2 full navigations — see the note in ar-overlay.spec.mjs on multi-navigation
    // budgets. Each load stalls on unreachable CDN <script>s before onload, so two
    // do not fit the default 30s. Assertions unchanged; only the budget.
    test.setTimeout(90_000);
    // Reproduces the reported bug: clues showed pre-ticked (green ✓ + a partly
    // filled report draft) on a fresh visit. A guest re-entering a scene — even
    // under a different role — must start clean, with markers and the report
    // draft in agreement (no green-markers / empty-report desync).
    await page.goto(viewer('navigator'));
    await waitActive(page);
    await logFirstClue(page);
    expect(await page.evaluate(() => window.ARHotspots.getObservationState().markedTotal)).toBeGreaterThan(0);
    // return to the same scene as a guest
    await page.goto(viewer('critic'));
    await waitActive(page);
    expect(await page.evaluate(() => window.ARHotspots.getObservationState().markedTotal)).toBe(0);
    await expect(page.locator('#fd-report-notes .fd-row.done')).toHaveCount(0);
});

// ── decision-point flow ─────────────────────────────────────────────────────
// The submitting flow runs as the RECORDER: under the recorder gate only the
// Recorder logs the official team answer (other roles suggest — see the
// dedicated gate tests below).
test('decision flow: trigger → choose an option → feedback with points → continue closes it', async ({ page }) => {
    await page.goto(viewer('recorder'));
    await waitActive(page);
    // The scenario's OWN decision points are loaded (not the built-in fallback):
    // hvac-refrigeration-01 owns dp1_diagnosis_priority.
    await page.waitForFunction(
        () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
            && window.decisionSystem.decisionPoints.dp1_diagnosis_priority), null, { timeout: 10000 });

    // Selecting an option opens a styled in-app confirm (replaced the native
    // confirm()); the "Confirm" click below lands the choice.

    const nextId = await page.evaluate(
        () => window.decisionSystem.getNextUnansweredDecision().id);
    expect(nextId).toBe('dp1_diagnosis_priority');
    await page.evaluate((id) => window.decisionSystem.triggerDecision(id), nextId);
    const container = page.locator('#decision-container');
    await expect(container).toHaveClass(/active/);

    const options = page.locator('#decision-options .decision-option');
    expect(await options.count()).toBeGreaterThan(0);
    // the Recorder submits directly: no gate note, options not read-only
    expect(await page.locator('#decision-gate-note').count()).toBe(0);
    await expect(options.first()).not.toHaveClass(/decision-option-readonly/);
    await options.first().click();
    await page.locator('.decision-confirm-ok').click(); // confirm the styled in-app dialog

    await expect(page.locator('#decision-feedback')).toHaveClass(/active/);
    // a scored (diagnostic) decision, so the points chip is shown
    await expect(page.locator('#feedback-points')).not.toBeEmpty();

    await page.locator('.decision-continue-btn').click();
    await expect(container).not.toHaveClass(/active/);
});

// ── decision recorder gate ──────────────────────────────────────────────────
// Only the Recorder logs the official team answer. Other roles see a gate note
// above visually read-only options; tapping one is an advisory SUGGESTION for
// the Recorder (captured as that member's vote for the research telemetry) —
// never the recorded team answer.
//
// The gate only engages when the device knows its TEAM (the marsvet-team blob
// the student shell writes): without one there is no Recorder to wait for, so
// solo/guest sessions stay ungated (pinned by its own test below). Seed a team
// with a UNIQUE per-load teamId — the shared teamDecisions doc persists across
// runs, and reusing an id would replay a previous run's official answer into
// the current run via the live subscription.
const seedTeam = (page, role) => page.addInitScript((r) => {
    try {
        localStorage.setItem('marsvet-team', JSON.stringify({
            teamName: 'E2E Gate Team',
            teamId: 'E2E-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
            teamMembers: ['s1', 's2', 's3', 's4'],
            role: r,
        }));
    } catch (e) {}
}, role);

test('decision gate: a non-Recorder cannot submit — a tap is a suggestion, not the team answer', async ({ page }) => {
    await seedTeam(page, 'navigator');
    await page.goto(viewer('navigator'));
    await waitActive(page);
    await page.waitForFunction(
        () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
            && window.decisionSystem.decisionPoints.dp1_diagnosis_priority), null, { timeout: 10000 });
    await page.evaluate(
        () => window.decisionSystem.triggerDecision(window.decisionSystem.getNextUnansweredDecision().id));
    await expect(page.locator('#decision-container')).toHaveClass(/active/);

    // the gate note says who sends, and offers no link to take it over
    await expect(page.locator('#decision-gate-note')).toBeVisible();
    await expect(page.locator('.decision-gate-unlock')).toHaveCount(0);

    // options render read-only for submission, described by the gate note
    const first = page.locator('#decision-options .decision-option').first();
    await expect(first).toHaveClass(/decision-option-readonly/);
    await expect(first).toHaveAttribute('aria-describedby', 'decision-gate-note');

    // tapping = suggestion: highlighted, but NO confirm dialog, NO feedback,
    // NO recorded answer; the card closes on it…
    await first.click();
    await expect(first).toHaveClass(/suggested/);
    await expect(page.locator('#decision-container')).not.toHaveClass(/active/);
    await page.waitForTimeout(250);   // a fixed wait on purpose: time for a confirm that must not come
    expect(await page.locator('#decision-confirm').count()).toBe(0);
    await expect(page.locator('#decision-feedback')).not.toHaveClass(/active/);
    expect(await page.evaluate(() => !!window.decisionSystem.answerSelected)).toBe(false);
    expect(await page.evaluate(
        () => window.decisionSystem.isDecisionAnswered(window.decisionSystem.currentDecision.id))).toBe(false);
    // …but it IS captured as the member's vote (the research telemetry)
    expect(await page.evaluate(() => window.decisionSystem.hasRoleVoted('navigator'))).toBe(true);
});

test('decision gate: when the Recorder\'s seat passes to the Critic, the Critic sends, held to the discuss window', async ({ page }) => {
    // There is no "No Recorder in your team?" link.
    // The seat module (js/recorder-seat.js) decides who sends from the
    // station's check-ins; here it is told the seat has passed, as the
    // station's record would tell it, and the Decide card follows.
    await seedTeam(page, 'critic');
    await page.goto(viewer('critic'));
    await waitActive(page);
    await page.waitForFunction(
        () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
            && window.decisionSystem.decisionPoints.dp1_diagnosis_priority), null, { timeout: 10000 });
    await page.evaluate(
        () => window.decisionSystem.triggerDecision(window.decisionSystem.getNextUnansweredDecision().id));
    await expect(page.locator('#decision-gate-note')).toBeVisible();
    await expect(page.locator('#decision-gate-note')).toContainText('Suggest an answer. The Recorder sends it.');
    await expect(page.locator('.decision-gate-unlock')).toHaveCount(0);
    const first = page.locator('#decision-options .decision-option').first();
    await expect(first).toHaveClass(/decision-option-readonly/);

    await page.evaluate(() => {
        window.MARSVET_RecorderSeat.state = () => ({ holder: 'critic', reason: 'seated' });
        document.dispatchEvent(new CustomEvent('recorder-seat-changed', { detail: { holder: 'critic', reason: 'seated' } }));
    });
    // The Critic sends now, held to the SAME discuss window the Recorder would be (Minor 6).
    await expect(first).not.toHaveClass(/decision-option-readonly/);
    await expect(first).toHaveClass(/decision-option-hold/);
    await expect(first).toBeDisabled();
    await page.evaluate(() => window.decisionSystem.onTimerEnd());
    await expect(first).toBeEnabled();
    // Said without a reason: the seat also passes from a Recorder who is
    // there but not in the research (18 Dec 2026).
    await expect(page.locator('#decision-gate-note')).toContainText("You send the team's answer here, in place of the Recorder.");

    // …and the full submit flow (confirm → feedback) works for the critic
    await first.click();
    await page.locator('.decision-confirm-ok').click();
    await expect(page.locator('#decision-feedback')).toHaveClass(/active/);
    expect(await page.evaluate(
        () => window.decisionSystem.getHistory().slice(-1)[0].submittedByRole)).toBe('critic');
});

test('decision gate: once the seat has passed to the Critic, everyone else waits for the Critic', async ({ page }) => {
    await seedTeam(page, 'navigator');
    await page.goto(viewer('navigator'));
    await waitActive(page);
    await page.waitForFunction(
        () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
            && window.decisionSystem.decisionPoints.dp1_diagnosis_priority), null, { timeout: 10000 });
    await page.evaluate(() => {
        window.MARSVET_RecorderSeat.state = () => ({ holder: 'critic', reason: 'seated' });
        window.decisionSystem.triggerDecision(window.decisionSystem.getNextUnansweredDecision().id);
    });
    await expect(page.locator('#decision-gate-note')).toContainText('Suggest an answer. The Critic sends it.');
    // Said once: the status line under it stays empty until there is news
    // ("Waiting for the Critic…" said the same thing a second time).
    await expect(page.locator('#decision-gate-status')).toHaveText('');
    await expect(page.locator('#decision-options .decision-option').first()).toHaveClass(/decision-option-readonly/);
});

// Minor 6: the Recorder no longer gets an instant official submit while the
// team is still inside the shared 30s discussion window — same timer for
// everyone, options disabled until it ends or every suggestion is in.
test('decision gate: the Recorder is held to the discuss window before the official submit', async ({ page }) => {
    await seedTeam(page, 'recorder');
    await page.goto(viewer('recorder'));
    await waitActive(page);
    await page.waitForFunction(
        () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
            && window.decisionSystem.decisionPoints.dp1_diagnosis_priority), null, { timeout: 10000 });
    await page.evaluate(
        () => window.decisionSystem.triggerDecision(window.decisionSystem.getNextUnansweredDecision().id));
    await expect(page.locator('#decision-container')).toHaveClass(/active/);

    // held: options disabled + the gate note explains the window
    const first = page.locator('#decision-options .decision-option').first();
    await expect(first).toHaveClass(/decision-option-hold/);
    await expect(first).toBeDisabled();
    await expect(page.locator('#decision-gate-note')).toContainText(/Discuss first/i);

    // every teammate's suggestion arriving lifts the hold without waiting out
    // the clock (the other lift — timer end — is pinned by the fallback test)
    await page.evaluate(() => {
        window.decisionSystem._remoteSuggestions = { navigator: 'a', narrator: 'a', critic: 'a' };
        if (window.decisionSystem._discussHoldActive() && window.decisionSystem._allSuggestionsIn()) {
            window.decisionSystem.stopTimer();
            window.decisionSystem._liftDiscussHold();
        }
    });
    await expect(first).toBeEnabled();

    // …then the normal official submit flow works
    await first.click();
    await page.locator('.decision-confirm-ok').click();
    await expect(page.locator('#decision-feedback')).toHaveClass(/active/);
    expect(await page.evaluate(
        () => window.decisionSystem.getHistory().slice(-1)[0].submittedByRole)).toBe('recorder');
});

// The class's deliberation time (hub Settings) reaches the page through the
// localStorage value app.js caches from the class record. The window is read
// off the engine, and so is the countdown, to the second or two the 1 Hz clock
// may already have taken: the page shows no clock, so #decision-timer stays hidden and empty.
test('decision gate: a class deliberation time replaces the 30 s default window', async ({ page }) => {
    await seedTeam(page, 'recorder');
    await page.addInitScript(() => {
        try { localStorage.setItem('marsvet-deliberation-seconds', '20'); } catch (e) {}
    });
    await page.goto(viewer('recorder'));
    await waitActive(page);
    await page.waitForFunction(
        () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
            && window.decisionSystem.decisionPoints.dp1_diagnosis_priority), null, { timeout: 10000 });
    await page.evaluate(
        () => window.decisionSystem.triggerDecision(window.decisionSystem.getNextUnansweredDecision().id));
    expect(await page.evaluate(() => window.decisionSystem.discussionWindowSeconds)).toBe(20);
    const left = await page.evaluate(() => window.decisionSystem.discussionTime);
    expect(left).toBeGreaterThanOrEqual(18);
    expect(left).toBeLessThanOrEqual(20);
    await expect(page.locator('#decision-timer')).toBeHidden();
    await expect(page.locator('#decision-timer')).toHaveText('');
});

// A device that carries a research arm runs the study's 30 s even when a
// class value is still cached (set before the class was pinned).
test('decision gate: a research arm keeps the 30 s window over a cached class value', async ({ page }) => {
    await seedTeam(page, 'recorder');
    await page.addInitScript(() => {
        try {
            localStorage.setItem('marsvet-deliberation-seconds', '20');
            localStorage.setItem('marsvet-condition', JSON.stringify({ condition: 'AR_SYMMETRIC', setBy: 'teacher' }));
        } catch (e) {}
    });
    await page.goto(viewer('recorder'));
    await waitActive(page);
    await page.waitForFunction(
        () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
            && window.decisionSystem.decisionPoints.dp1_diagnosis_priority), null, { timeout: 10000 });
    await page.evaluate(
        () => window.decisionSystem.triggerDecision(window.decisionSystem.getNextUnansweredDecision().id));
    expect(await page.evaluate(() => window.decisionSystem.discussionWindowSeconds)).toBe(30);
    const left = await page.evaluate(() => window.decisionSystem.discussionTime);
    expect(left).toBeGreaterThanOrEqual(28);
    expect(left).toBeLessThanOrEqual(30);
    await expect(page.locator('#decision-timer')).toBeHidden();
});

// A class set to Shared information, for a student with NO research arm:
// every role sees every hotspot, and the telemetry tag stays the AR_ASYM
// default rather than borrowing an arm.
test('class Shared information: a student with no arm sees the full hotspot set', async ({ page, context }) => {
    await seedTeam(page, 'navigator');
    await page.goto(viewer('navigator'));
    await waitActive(page);
    const roleDivided = await page.evaluate(() => window.ARHotspots.getObservationState().total);

    const shared = await context.newPage();
    await shared.addInitScript(() => {
        try { localStorage.setItem('marsvet-class-info-mode', 'shared'); } catch (e) {}
    });
    await shared.goto(viewer('navigator'));
    await waitActive(shared);
    const state = await shared.evaluate(() => ({
        total: window.ARHotspots.getObservationState().total,
        all: window.ARHotspots._state.hotspots.length,
        condition: window.ARHotspots.getObservationState().condition,
    }));
    expect(state.total).toBe(state.all);
    expect(roleDivided).toBeLessThan(state.total);
    expect(state.condition).toBe('AR_ASYM');
});

// Regression guard: a device WITHOUT team context (solo/guest, cleared storage,
// direct link) must never be gated — the page coerces a missing role to
// 'navigator', and gating such a student would dead-end them behind a
// "waiting for your Recorder" status that can never resolve (no teamId means
// no shared team doc to sync through).
test('decision gate: a solo/guest student (no team) is not gated and can answer directly', async ({ page }) => {
    // NO marsvet-team blob seeded — the viewer() URL also carries no team.
    await page.goto(viewer('navigator'));
    await waitActive(page);
    await page.waitForFunction(
        () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
            && window.decisionSystem.decisionPoints.dp1_diagnosis_priority), null, { timeout: 10000 });
    await page.evaluate(
        () => window.decisionSystem.triggerDecision(window.decisionSystem.getNextUnansweredDecision().id));
    await expect(page.locator('#decision-container')).toHaveClass(/active/);

    // no gate note, options fully submittable
    expect(await page.locator('#decision-gate-note').count()).toBe(0);
    const first = page.locator('#decision-options .decision-option').first();
    await expect(first).not.toHaveClass(/decision-option-readonly/);

    // the full submit flow (confirm → feedback → recorded answer) works
    await first.click();
    await page.locator('.decision-confirm-ok').click();
    await expect(page.locator('#decision-feedback')).toHaveClass(/active/);
    expect(await page.evaluate(
        () => window.decisionSystem.isDecisionAnswered(window.decisionSystem.getHistory().slice(-1)[0].decisionId))).toBe(true);
});

// Regression guard for the core bug: a non-HVAC scenario must show ITS OWN
// decisions, not the built-in HVAC walk-in-cooler/condenser fallback.
test('decision data is scenario-specific: tourism loads tourism decisions, not the HVAC fallback', async ({ page }) => {
    await page.goto('/scene-viewer.html?scenario=tourism-01&location=0&role=navigator');
    await waitActive(page);
    await page.waitForFunction(
        () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
            && Object.keys(window.decisionSystem.decisionPoints).length), null, { timeout: 10000 });

    const info = await page.evaluate(() => {
        const dp = window.decisionSystem.decisionPoints;
        const ids = Object.keys(dp);
        const firstQ = window.decisionSystem.getText(dp[ids[0]].question);
        return { ids, firstQ };
    });
    // none of the generic HVAC fallback ids (dp1..dp6) leaked in
    expect(info.ids.some((id) => /^dp[1-6]$/.test(id))).toBe(false);
    // and the prompt is the tourism front-desk decision, not refrigeration
    expect(info.firstQ.toLowerCase()).not.toContain('evaporator');
    expect(info.firstQ.toLowerCase()).toMatch(/room|guest/);
});

// ── Talk button (NPC greeting) ───────────────────────────────────────────────
// hvac-01 has an authored rich-dialogue NPC (Maria) for its locations.
test('Talk button: HVAC-01 opens Maria\'s authored greeting', async ({ page }) => {
    await page.goto(viewer('navigator'));
    await waitActive(page);
    await page.waitForFunction(
        () => window.dialogueSystem && document.getElementById('dialogue-container'),
        null, { timeout: 10000 });
    await page.evaluate(() => window.showDialogue());
    await expect(page.locator('#dialogue-container')).toHaveClass(/active/);
    await expect(page.locator('#npc-name')).toHaveText(/Maria/);
    // typewriter fills the text node — wait for a meaningful greeting to land
    await expect.poll(() => page.evaluate(
        () => (document.getElementById('dialogue-text').textContent || '').length))
        .toBeGreaterThan(30);
});

// Regression for the empty-Talk bug: scenarios WITHOUT an authored dialogue tree
// (11 of 12) must greet with their own mentor character, not an empty box or
// the HVAC fallback NPC.
test('Talk button: tourism greets its own mentor, not an empty box or HVAC Maria', async ({ page }) => {
    await page.goto('/scene-viewer.html?scenario=tourism-01&location=0&role=navigator');
    await waitActive(page);
    await page.waitForFunction(
        () => window.dialogueSystem && document.getElementById('dialogue-container'),
        null, { timeout: 10000 });
    await page.evaluate(() => window.showDialogue());
    await expect(page.locator('#dialogue-container')).toHaveClass(/active/);
    // a real, scenario-specific greeting rendered (not empty, not Maria)
    await expect(page.locator('#npc-name')).not.toHaveText(/Maria/);
    await expect.poll(() => page.evaluate(
        () => (document.getElementById('dialogue-text').textContent || '').length))
        .toBeGreaterThan(30);
    const text = await page.evaluate(
        () => document.getElementById('dialogue-text').textContent.toLowerCase());
    expect(text).not.toContain('evaporator');
});

// Regression guard: no HVAC content may bleed into a non-HVAC scene when a
// decision is made.
//
// The guard used to be phrased against the legacy `story-flow` orchestrator, which
// hard-coded the hvac-week1 scenario, hooked the global decision events, and
// once overwrote the dialogue NPC with the HVAC mentor while running a shadow
// points tally on top of any scenario. An earlier fix neutered it behind an
// opt-in flag nothing set; the fix deleted it outright, so the assertions about
// `window.storyFlow`'s internals have nowhere to point. The BEHAVIOUR they
// protected is what is checked here instead — which is the stronger test, since
// it fails for any future hijacker, not only that one.
test('a decision on a tourism scene pulls in no HVAC content', async ({ page }) => {
    // role=recorder: under the recorder gate the decision click below must be a
    // REAL submission (a navigator tap is only an advisory suggestion).
    await page.goto('/scene-viewer.html?scenario=tourism-01&location=0&role=recorder');
    await waitActive(page);
    await page.waitForFunction(() => !!window.decisionSystem, null, { timeout: 10000 });

    // The deleted orchestrator is gone, and nothing re-registered its global.
    expect(await page.evaluate(() => typeof window.storyFlow)).toBe('undefined');

    await page.evaluate(() => {
        const id = window.decisionSystem.getNextUnansweredDecision().id;
        window.decisionSystem.triggerDecision(id);
    });
    await page.locator('#decision-options .decision-option').first().click();
    await page.locator('.decision-confirm-ok').click(); // confirm the styled in-app dialog
    await expect(page.locator('#decision-feedback')).toHaveClass(/active/);

    // The visible symptom of the old hijack: HVAC vocabulary and the HVAC
    // mentor appearing in a hotel scenario.
    const body = await page.evaluate(() => document.body.innerText.toLowerCase());
    for (const leak of ['evaporator', 'walk-in cooler', 'maria papadopoulos']) {
        expect(body, `"${leak}" leaked into tourism-01`).not.toContain(leak);
    }
});

// ── side panels ─────────────────────────────────────────────────────────────
// Info and Characters. There is no Vocabulary panel: the station page's Words list and the writing page's word bank
// carry the same words.
test('panels: info / agents each toggle open (visible + active) and closed', async ({ page }) => {
    await page.goto(viewer('navigator'));
    await waitActive(page);

    for (const [fn, panel] of [
        ['toggleInfoPanel', '#ar-info-panel'],
        ['toggleAgentsPanel', '#agents-panel'],
    ]) {
        await page.evaluate((f) => window[f](), fn);
        await expect(page.locator(panel)).toHaveClass(/active/);
        await expect(page.locator(panel)).toBeVisible();
        await page.evaluate((f) => window[f](), fn);
        await expect(page.locator(panel)).not.toHaveClass(/active/);
    }
});

test('panels: the AR view lists no words; More opens Station Info and Characters only', async ({ page }) => {
    await page.goto(viewer('navigator'));
    await waitActive(page);
    expect(await page.locator('#vocab-panel, #vocab-terms-list, #lbl-vocab').count()).toBe(0);
    expect(await page.evaluate(() => typeof window.toggleVocabPanel)).toBe('undefined');
    expect(await page.locator('#more-menu button').count()).toBe(2);
    // The dictionary popup still loads on the page.
    await expect.poll(() => page.evaluate(() => !!(window.__vocabSpec && window.__vocabSpec.dict))).toBe(true);
});

// Regression guard (issue role-info-duplication): the role-exclusive briefing
// (the asymmetric jigsaw clue) has exactly ONE home — the interactive role
// briefing card in the student app, which owns the "Mark shared with my team"
// workflow and its instrumentation. The viewer's Info panel used to repeat the
// same secret in a "for your eyes only" box; it must now stay role-blind:
// identical for every role, never leaking role-private text, while still
// carrying the shared location content.
test('info panel is role-blind: no role-exclusive secrets, identical across roles', async ({ page }) => {
    // 2 full navigations, made through the helper below — see the sibling note on
    // multi-navigation budgets. Each load stalls on unreachable CDN <script>s
    // before onload, so two do not fit the default 30s.
    test.setTimeout(90_000);
    const infoText = async (role) => {
        await page.goto(viewer(role));
        await waitActive(page);
        await page.evaluate(() => window.toggleInfoPanel());
        await expect(page.locator('#ar-info-panel')).toHaveClass(/active/);
        return page.evaluate(() => document.getElementById('ar-info-content').textContent);
    };
    const nav = await infoText('navigator');
    const rec = await infoText('recorder');
    // hvac-refrigeration-01 loc 0 DOES author per-role secrets ("NAVIGATOR
    // ONLY: …" / "RECORDER ONLY: …"), so their absence here is meaningful.
    expect(nav).not.toMatch(/NAVIGATOR ONLY/i);
    expect(rec).not.toMatch(/RECORDER ONLY/i);
    expect(nav).not.toMatch(/for your eyes only|μόνο για εσάς/i);
    expect(nav).toEqual(rec);
    // still the shared location panel, not an emptied shell
    expect(nav).toMatch(/Walk-in Cooler/i);
});

// Regression guard: the Info panel must never render an EMPTY arContent card.
// The Template 5-6 HVAC scenes (hvac-05/06) author title-only / contentless
// arContent placeholders whose title is a bare string (not {en,el}), which the
// old renderer turned into empty boxes at the foot of the panel. The renderer
// now resolves string-or-object title/content and skips any card with no body.
test('info panel renders real (non-placeholder) arContent cards, none empty', async ({ page }) => {
    // 9 full navigations: in a network-restricted sandbox each page load stalls on
    // the external CDN <script>s before onload, so the default 30s cannot fit
    // them. Harmless where the CDN is reachable.
    //
    // Raised from 180s, which was sized when a stalled load cost ~13s. Measured
    // again at ~25s, so nine of them no longer fit either and the test timed out at
    // 3.1 minutes with every assertion still unverified.
    //
    // The budget is the conservative fix, not the good one. The navigations wait
    // until 'load', which by definition waits for subresources the test does not
    // need — waitActive() below is what it actually depends on. Switching to
    // 'domcontentloaded' would make the whole file immune to a slow third party
    // rather than merely tolerant of it, but it changes the wait semantics of
    // every navigation in the suite, so it wants a deliberate pass with someone
    // watching for flakiness rather than a late-night sweep.
    test.setTimeout(300_000);
    const cardStats = async (scenario, role = 'navigator', lang = 'en') => {
        await page.goto(`/scene-viewer.html?scenario=${scenario}&location=0&role=${role}&lang=${lang}`);
        await waitActive(page);
        await page.evaluate(() => window.toggleInfoPanel());
        await expect(page.locator('#ar-info-panel')).toHaveClass(/active/);
        return page.evaluate(() => {
            const cards = [...document.querySelectorAll('#ar-info-content div')]
                .filter((d) => /border-left/.test(d.getAttribute('style') || ''));
            return {
                total: cards.length,
                empty: cards.filter((d) => !d.innerText.trim()).length,
                texts: cards.map((d) => d.innerText.trim()),
                panel: document.getElementById('ar-info-content').innerText,
            };
        });
    };
    // hvac-06's arContent is all contentless → no cards rendered, and crucially none empty.
    const h06 = await cardStats('hvac-refrigeration-06');
    expect(h06.empty).toBe(0);
    // a scene with real arContent still renders its (non-empty) cards.
    const h01 = await cardStats('hvac-refrigeration-01');
    expect(h01.total).toBeGreaterThan(0);
    expect(h01.empty).toBe(0);
    // Tourism locations used to ship a placeholder card ("Location N:"/"Part N:"
    // restating the title, with half-English Greek). They now carry a REAL
    // readout card: present, non-empty, and never the placeholder string.
    for (const scenario of ['tourism-01', 'tourism-02', 'tourism-03', 'tourism-04', 'tourism-05', 'tourism-06']) {
        const t = await cardStats(scenario);
        expect(t.total).toBeGreaterThan(0);
        expect(t.empty).toBe(0);
        for (const txt of t.texts) expect(txt).not.toMatch(/^(Location|Part)\s*\d+\s*:/);
    }
    // Greek panel: the real card renders in Greek — no half-English placeholder
    // ("Τοποθεσία 1: Guest Arrival…") and no English card title leaking through.
    const el = await cardStats('tourism-01', 'navigator', 'el');
    expect(el.panel).not.toMatch(/Τοποθεσία\s*\d+\s*:/);
    expect(el.panel).not.toContain('Reservation Summary');
    expect(el.panel).toContain('Σύνοψη Κράτησης');
});

// ── UI-chrome localisation ───────────────────────────────────────────────────
// The static chrome (bottom-bar labels, panel titles, tracker text, status
// labels) used to be hardcoded English and ignored the EN/EL toggle. Guard
// that it now follows the language — and that the toggle button itself reflects
// the active language on load (it used to stay "EN" even on ?lang=el).
test('chrome localisation: scene-viewer chrome follows the EN/EL toggle', async ({ page }) => {
    // NOTE: the bottom-bar "Talk" button (lbl-talk) was removed from
    // scene-viewer.html (dialogue now opens from the Characters panel). The
    // bar is More, the camera (its words are the camera
    // mode's) and Decide; More's rows are Station Info and Characters (it has no
    // Vocabulary row); the findings count sits over the
    // station's name, and Next is on the station page.
    const labels = () => page.evaluate(() => ({
        // The «ΕΛ | EN» switch: the option marked as in use.
        langBtn: document.querySelector('#lang-toggle [aria-pressed="true"]').textContent.trim(),
        bar: ['lbl-more', 'lbl-decide']
            .map((id) => document.getElementById(id).textContent.trim()),
        more: ['lbl-info', 'lbl-characters']
            .map((id) => document.getElementById(id).textContent.trim()),
        infoTitle: document.getElementById('info-panel-title').textContent.trim(),
        badge: document.getElementById('location-badge').textContent.trim(),
        count: document.getElementById('obs-count').textContent.trim(),
    }));

    // Loaded directly in Greek — chrome and the toggle button are Greek.
    await page.goto('/scene-viewer.html?scenario=tourism-01&location=0&role=navigator&lang=el');
    await waitActive(page);
    let s = await labels();
    expect(s.langBtn).toBe('ΕΛ');                       // toggle reflects ?lang=el (no desync)
    expect(s.bar).toEqual(['Περισσότερα', 'Απόφαση']);
    expect(s.more).toEqual(['Πληροφορίες σταθμού', 'Χαρακτήρες']);
    expect(s.infoTitle).toBe('Πληροφορίες σταθμού');
    expect(s.badge).toMatch(/^Σταθμός /);
    expect(s.count).toMatch(/^Ευρήματα \d+\/\d+$/);
    // No English chrome leaking through while in Greek.
    for (const en of ['More', 'Characters', 'Station Info', 'Vocabulary', 'Decide', 'Findings']) {
        expect(JSON.stringify(s)).not.toContain(en);
    }

    // Toggling back to English repaints the chrome to English.
    await page.evaluate(() => window.toggleLanguage());
    s = await labels();
    expect(s.langBtn).toBe('EN');
    expect(s.bar).toEqual(['More', 'Decide']);
    expect(s.more).toEqual(['Station Info', 'Characters']);
    expect(s.infoTitle).toBe('Station Info');
    expect(s.badge).toMatch(/^Station /);
    expect(s.count).toMatch(/^Findings \d+\/\d+$/);
});

// Pure-data guard (no page): user-facing { en, el } strings must be authored, not
// the machine placeholders the generator left behind. Two locations used to ship
// the placeholders to real surfaces — the role-briefing / AR "ghost-timeframe"
// (narrativePerspectives.timeframe read "Location 1") and the info-panel cards
// ("Location N: <title>"). Catch the whole class: any pair ending in
// "Location N" / "Part N" / "Τοποθεσία N" (incl. a "DEPT — Location N" suffix).
test('scenario data ships no machine placeholders in user-facing strings', () => {
    const dataPath = fileURLToPath(new URL('../../ar-app/scenarios-data.js', import.meta.url));
    const D = new Function('var window={};' + readFileSync(dataPath, 'utf8') + ';return SCENARIOS_DATA;')();
    const PLACEHOLDER = /(?:Location|Part|Τοποθεσία)\s+\d+\s*$/;
    const COLON = /^(?:Location|Part|Τοποθεσία)\s*\d+\s*:/;
    const bad = [];
    (function walk(o, field) {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) { o.forEach((v) => walk(v, field)); return; }
        if (typeof o.en === 'string' && o.en.trim()) {
            const en = o.en.trim(), el = String(o.el || '').trim();
            for (const s of [en, el]) {
                if (PLACEHOLDER.test(s) || COLON.test(s)) { bad.push(`${field}: ${JSON.stringify(o.en)}`); break; }
            }
        }
        for (const k in o) if (k !== 'en' && k !== 'el') walk(o[k], k);
    })(D, '(root)');
    expect(bad, `placeholder strings found:\n${bad.join('\n')}`).toEqual([]);
});
