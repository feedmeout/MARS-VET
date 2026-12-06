/**
 * The completion screen spoke to students in the researcher's words.
 *
 * The dark card at the top of "Your Team's Work" — the screen that tells a
 * 15-year-old how their lesson went — was labelled
 *
 *     Research Collaboration Score
 *     Team Interdependence   Info Integration   Info Sharing Events
 *
 * The labels are the names of the STUDY's constructs, not descriptions of anything
 * a student did. The Greek was a faithful translation of the same jargon
 * («Βαθμολογία Ερευνητικής Συνεργασίας», «Αλληλεξάρτηση Ομάδας»), so it read
 * no better — arguably worse, since those are register-heavy in Greek too.
 *
 * The progress page's team-card fallback was a hardcoded English
 * 'Your Team', so a guest or a paper student who reached the dashboard before
 * a team name was stored got one English phrase on an otherwise-Greek page.
 *
 * Both findings were closed earlier; verified below rather than re-fixed.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const I18N = read('ar-app/js/login-i18n.js');
const APP = read('ar-app/app.js');
const PROGRESS = read('ar-app/student-progress.html');

/** An i18n entry's en/el pair. */
function entry(key) {
    const at = I18N.indexOf(`'${key}':`);
    assert.notEqual(at, -1, key + ' must be defined');
    const line = I18N.slice(at, I18N.indexOf('\n', I18N.indexOf('el:', at)));
    const en = (line.match(/en: '((?:[^'\\]|\\.)*)'/) || [])[1];
    const el = (line.match(/el: '((?:[^'\\]|\\.)*)'/) || [])[1];
    assert.ok(en, key + ' needs English');
    assert.ok(el, key + ' needs Greek');
    return { en, el };
}

const CARD = ['comp.researchScore', 'comp.interdependence',
              'comp.integration', 'comp.sharingEvents'];

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('the completion card no longer says "Research"', () => {
    // The finding. A student is not a research subject to themselves.
    for (const key of CARD) {
        const { en, el } = entry(key);
        assert.ok(!/Research/i.test(en), `${key} EN: "${en}"`);
        assert.ok(!/Ερευνητικ/i.test(el), `${key} EL: "${el}"`);
    }
});

test('nor the rest of the construct vocabulary', () => {
    const banned = {
        en: /Interdependence|Integration\b|Sharing Events/i,
        el: /Αλληλεξάρτηση|Ενσωμάτωση|Συμβάντα/i,
    };
    for (const key of CARD) {
        const { en, el } = entry(key);
        assert.ok(!banned.en.test(en), `${key} EN: "${en}"`);
        assert.ok(!banned.el.test(el), `${key} EL: "${el}"`);
    }
});

test('it says what the student actually did', () => {
    // Replacing jargon with different jargon, or with nothing, would be no
    // better. Each label has to describe an action they took.
    assert.equal(entry('comp.researchScore').en, 'How well your team worked together');
    assert.equal(entry('comp.interdependence').en, 'Relying on each other');
    assert.equal(entry('comp.integration').en, 'Bringing information together');
    assert.equal(entry('comp.sharingEvents').en, 'Times you shared something');
});

test('the Greek is plain Greek, not a translation of the jargon', () => {
    assert.equal(entry('comp.researchScore').el, 'Πόσο καλά δούλεψε η ομάδα σου');
    // In the singular since 2 Dec 2026, as the rest of the student app.
    assert.equal(entry('comp.interdependence').el, 'Στήριξη ο ένας στον άλλο');
    assert.equal(entry('comp.integration').el, 'Συνδυασμός πληροφοριών');
    assert.equal(entry('comp.sharingEvents').el, 'Φορές που μοιράστηκες κάτι');
});

test('the English FALLBACKS match the keys', () => {
    // The fallback only renders if the i18n module fails to load — but it is
    // also what the next reader sees in app.js, and a stale one there is how
    // the old wording comes back.
    for (const key of CARD) {
        const { en } = entry(key);
        assert.ok(APP.includes(`window.i18nT('${key}', '${en}')`),
            `${key}'s fallback in app.js still differs from its key`);
    }
});

test('the MEASURES are untouched — only the labels', () => {
    // The row is about what a student is told, not about what is computed.
    // Changing a number here would change the study.
    assert.match(APP, /interdependenceScore/);
    assert.match(APP, /integrationScore/);
    assert.match(APP, /totalSharingEvents/);
    assert.match(read('ar-app/analytics/research-analytics-export.js'), /Info Sharing Events/,
        'the export column keeps its research name');
});

test('the TEACHER dashboard keeps its own vocabulary', () => {
    // Deliberate. "Info Integration" on the orchestration dashboard is read
    // by a teacher against the research design; the student card is not.
    assert.match(read('ar-app/teacher-dashboard/index.html'),
        /<span class="stat-label"(?: data-i18n="dash\.analytics\.integration")?>Info Integration<\/span>/);
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('the team-card fallback is translated', () => {
    const { en, el } = entry('progress.yourTeam');
    assert.equal(en, 'Your Team');
    assert.equal(el, 'Η ομάδα σου');
    assert.match(PROGRESS, /const NO_TEAM_NAME = tProg\('progress\.yourTeam', 'Your Team'\);/);
});

test('the translated sentinel never reaches a data-layer comparison', () => {
    // The first fix translated the display fallback; a later one finished the job. The
    // translated string used to be COMPARED — both in the progress page's session
    // filter and (worse) passed into getLocalSessionMetrics, whose
    // solo-device tolerance tests its sentinel in English. On a Greek device
    // the tolerance never engaged and every metric zeroed, while the same
    // device showed real numbers in English. The data layer now sees
    // realTeamName (null when no team is known) and the translated string is
    // display-only.
    assert.match(PROGRESS, /const realTeamName = /);
    assert.match(PROGRESS, /const teamName = realTeamName \|\| NO_TEAM_NAME;/);
    assert.match(PROGRESS, /getLocalSessionMetrics\(realTeamName\)/,
        'the data layer receives the nullable real name, not the display fallback');
    assert.match(PROGRESS, /\|\| !realTeamName\)\) return;/,
        'the session filter keys off realTeamName nullability');
    assert.equal((PROGRESS.match(/teamName === NO_TEAM_NAME/g) || []).length, 0,
        'no comparison against the translated sentinel may remain');
    assert.ok(!/teamName === 'Your Team'/.test(PROGRESS),
        'no hardcoded comparison may remain');
    // Comments stripped: explanations may quote the old literal.
    const code = PROGRESS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.equal((code.match(/'Your Team'/g) || []).length, 1,
        'exactly one place may still name it: the tProg fallback');
});

test('it is resolved once, before it is used', () => {
    const declAt = PROGRESS.indexOf('const NO_TEAM_NAME =');
    const realAt = PROGRESS.indexOf('const realTeamName =');
    const useAt = PROGRESS.indexOf('realTeamName || NO_TEAM_NAME;');
    assert.ok(declAt !== -1 && realAt !== -1 && declAt < realAt && realAt < useAt);
});

// ---------------------------------------------------------------------------
// Verified, not re-fixed.
// ---------------------------------------------------------------------------

test('both were closed by earlier rows and still are', () => {
    // Both keys came with earlier fixes.
    // Pinned so the ticks rest on an assertion rather than on a reading of
    // another row's diff.
    for (const key of ['roster.teamFullWait', 'paper.standings.title']) {
        const { en, el } = entry(key);
        assert.ok(en.length > 3, key);
        assert.ok(/[Ͱ-Ͽ]/.test(el), key + ' needs real Greek');
    }
    assert.match(APP, /window\.i18nT\('roster\.teamFullWait',/);
    assert.match(read('ar-app/js/leaderboard-ui.js'), /this\._t\('paper\.standings\.title',/);
});
