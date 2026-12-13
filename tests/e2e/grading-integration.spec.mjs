/**
 * Role-integration grading must be scenario- and language-agnostic.
 *
 * Regression guard for the bug where the grading rubric was built by matching
 * each role's English info against hardcoded HVAC keywords ("temperature"/"°C"/
 * "reading" …): tourism locations matched nothing, registered zero requirements,
 * and reports were never graded on integration (length-only fallback). A team
 * writing in Greek was matched against English terms, so even HVAC scores were
 * depressed. The rubric is now derived from each role's own roleExclusiveInfo
 * (distinctive, largely language-invariant tokens), drawn from EN + EL.
 */
import { test, expect } from '../fixtures.mjs';

// The backend is the in-page fake, with nobody signed in, as on a student's device.
test.use({ fakeFirebase: { user: null } });

async function boot(page) {
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.app && window.SCENARIOS_DATA && window.CASES));
}

function scenarioById(page, id) {
    return page.evaluate((sid) => {
        for (const k in window.SCENARIOS_DATA) {
            const c = window.SCENARIOS_DATA[k];
            if (c.scenarios) { const s = c.scenarios.find((x) => x.id === sid); if (s) return { spec: k, found: true }; }
        }
        return { found: false };
    }, id);
}

// Drive the real extract → setRequiredInfoElements → validate pipeline.
async function grade(page, id, lang, response) {
    return page.evaluate(({ sid, lng, resp }) => {
        window.app.currentLanguage = lng;
        let spec = null, scenario = null;
        for (const k in window.SCENARIOS_DATA) {
            const c = window.SCENARIOS_DATA[k];
            if (c.scenarios) { const s = c.scenarios.find((x) => x.id === sid); if (s) { spec = k; scenario = s; break; } }
        }
        const loc = scenario.locations[0];
        const req = window.app.extractRequiredInfoElements(loc);
        const reiRoles = Object.keys((loc.content && loc.content.roleExclusiveInfo) || loc.roleExclusiveInfo || {});
        window.CASES.initializeScenario(sid, { currentRole: 'navigator', teamName: 't', specialization: spec });
        window.CASES.setRequiredInfoElements(0, req);
        const r = window.CASES.validateInfoIntegration(0, resp, { mode: 'plain', filledFields: 5, checkedChecks: 1, totalFields: 5 });
        return { gradedRoles: Object.keys(req).length, infoRoles: reiRoles.length, score: r.score, messages: r.feedback.map((f) => f.message) };
    }, { sid: id, lng: lang, resp: response });
}

test('tourism location is graded on role integration (was: zero requirements → ungraded)', async ({ page }) => {
    await boot(page);
    // A report weaving in each role's concrete details earns a high score
    // (the station's pieces).
    const good = 'VIP guest Mr. David Harrington has a 5-night booking with a full sea view and checks in after 23:00. '
        + 'The concierge closes at 22:00, so we gave him the night manager\'s extension 501. Of the three Superior '
        + 'Sea-View rooms, 312 has no king bed, so only Room 507 fits; a Do Not Disturb error kept its welcome basket out.';
    const r = await grade(page, 'tourism-01', 'en', good);
    expect(r.gradedRoles).toBe(r.infoRoles);   // every role with info is graded
    expect(r.gradedRoles).toBeGreaterThanOrEqual(4);
    expect(r.score).toBeGreaterThan(0.7);
    // Never the unverifiable length-only fallback.
    expect(r.messages.join(' ')).not.toMatch(/could not be validated/i);
});

test('a trivial / off-topic report scores 0 on integration', async ({ page }) => {
    await boot(page);
    const trivial = 'Everything looked fine and the customer was happy. We completed the required work and '
        + 'provided a good service overall. Nothing important was missing and the location was ready.';
    const r = await grade(page, 'tourism-01', 'en', trivial);
    expect(r.score).toBe(0);
});

test('a Greek-language report earns integration credit (was: matched only English terms)', async ({ page }) => {
    await boot(page);
    const greek = 'Ο VIP πελάτης Mr. David Harrington έχει κράτηση 5 νυχτών και φτάνει μετά τις 23:00. Το κονσιέρζ '
        + 'κλείνει στις 22:00, οπότε του δώσαμε το εσωτερικό 501 του υπεύθυνου νύχτας. Από τα δωμάτια Superior '
        + 'Sea-View το 312 δεν έχει υπέρδιπλο κρεβάτι, άρα ταιριάζει μόνο το 507.';
    const r = await grade(page, 'tourism-01', 'el', greek);
    expect(r.score).toBeGreaterThan(0.5);
    // Feedback is localised to Greek.
    expect(r.messages.join(' ')).toMatch(/[Ͱ-Ͽ]/);
    expect(r.messages.join(' ')).not.toMatch(/was integrated|Missing/);
});

test('HVAC integration still grades correctly', async ({ page }) => {
    await boot(page);
    const r = await grade(page, 'hvac-refrigeration-01', 'en',
        'We inspected the walk-in cooler. Last night\'s 8-minute defrost should have run 25 minutes, and the door '
        + 'is propped open 10 to 15 minutes daily. The cooler reads 6°C, over the 5°C food-safety limit, and the '
        + 'compressor runtime is up 40%, nearly nonstop for 14 days.');
    expect(r.gradedRoles).toBe(r.infoRoles);
    expect(r.score).toBeGreaterThan(0.5);
});

// ── Field-level (answer-key) grading of structured templates ───────────────
// Production repro: junk ("DSADS") typed into 3 of ~12 blanks of the condenser
// template earned "Good Teamwork! 50%" because scoring was presence/length
// only and the 150 "words" were the template's own boilerplate.

// Grade the REAL condenser location (hvac-refrigeration-01 loc[1]) through the
// authored answers array, exactly the way submitWritingTask feeds the scorer.
async function gradeStructured(page, mutateValues) {
    return page.evaluate((mutateSrc) => {
        const mutate = eval(`(${mutateSrc})`);
        window.app.currentLanguage = 'en';
        const scenario = window.SCENARIOS_DATA['hvac-refrigeration'].scenarios
            .find((s) => s.id === 'hvac-refrigeration-01');
        const loc = scenario.locations[1];
        const high = loc.writingTask.scaffolding.high;
        const answers = high.answers;
        const req = window.app.extractRequiredInfoElements(loc);
        window.CASES.initializeScenario('hvac-refrigeration-01', { currentRole: 'recorder', teamName: 't' });
        window.CASES.setRequiredInfoElements(1, req);

        const values = mutate(answers);
        const filled = values.filter((v) => (v || '').trim().length > 0).length;
        const stats = {
            mode: 'structured',
            totalFields: values.length,
            filledFields: filled,
            totalChecks: 4,
            checkedChecks: 0,
            fieldValues: values,
            fieldLabels: values.map((_, i) => `Blank ${i + 1}`),
            userText: values.map((v) => (v || '').trim()).filter(Boolean).join('\n'),
            answers,
        };
        // The serialized response still contains template prose — the scorer
        // must ignore it for word counts and keyword credit.
        const result = window.CASES.validateInfoIntegration(1, high.template, stats);
        const panel = window.CollabUI.createIntegrationFeedback(result);
        return {
            score: result.score,
            graded: result.graded || null,
            unvalidated: !!result.unvalidated,
            breakdown: result.breakdown || null,
            panelText: panel.textContent.replace(/\s+/g, ' ').trim(),
        };
    }, mutateValues.toString());
}

test('structured gibberish (3 junk fields of 12+) scores < 0.2 with a non-celebratory header', async ({ page }) => {
    await boot(page);
    const r = await gradeStructured(page, (answers) => {
        const values = answers.map(() => '');
        values[0] = 'DSADS';
        values[1] = 'SDDF';
        values[2] = 'QWERT';
        return values;
    });
    expect(r.graded).toBe('answers');
    expect(r.score).toBeLessThan(0.2);
    // Header must be honest — never applause for junk.
    expect(r.panelText).not.toMatch(/Excellent Collaboration|Good Teamwork|Εξαιρετική|Καλή Ομαδική/i);
    // Labelled for what it measures (not "More Collaboration Needed"): a count of matching answers.
    expect(r.panelText).toMatch(/Report check: 0 of \d+ checked answers match/i);
    // And never the length-only fallback message counting template prose.
    expect(r.panelText).not.toMatch(/Response recorded \(\d+ words\)/i);
});

test('filling the blanks with the authored correct values scores > 0.7', async ({ page }) => {
    await boot(page);
    const r = await gradeStructured(page, (answers) => answers.map((spec) => {
        if (spec === null) {
            return 'The team discussed this section together and recorded the shared findings clearly.';
        }
        if (spec.num) return `${spec.num.value} ${spec.unit || ''}`.trim();
        if (spec.range) return `${(spec.range.min + spec.range.max) / 2} ${spec.unit || ''}`.trim();
        return spec.accept.en[0] || spec.accept.el[0];
    }));
    expect(r.graded).toBe('answers');
    expect(r.score).toBeGreaterThan(0.7);
    expect(r.breakdown.factualCorrect).toBe(r.breakdown.factualTotal);
    expect(r.panelText).not.toMatch(/More Collaboration Needed/i);
});

test('condenser location registers role requirements on BOTH scenario-entry paths', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
        const scenario = window.SCENARIOS_DATA['hvac-refrigeration'].scenarios
            .find((s) => s.id === 'hvac-refrigeration-01');
        const direct = window.app.extractRequiredInfoElements(scenario.locations[1]);

        // The QR-scan / URL-resume path (loadScenarioById) used to skip
        // requirement registration entirely — the production 50% bug.
        window.app.currentRole = 'recorder';
        window.app.teamName = 'e2e-team';
        window.CASES.requiredInfoElements = {};
        window.app.loadScenarioById('hvac-refrigeration-01', 1);
        const viaLoad = window.CASES.requiredInfoElements[1] || {};
        return {
            gradedRoles: Object.keys(direct).length,
            loadPathRoles: Object.keys(viaLoad).length,
        };
    });
    expect(r.gradedRoles).toBeGreaterThanOrEqual(1);
    expect(r.loadPathRoles).toBeGreaterThanOrEqual(1);
});
