/**
 * Students must not choose the subject.
 *
 * Teachers assign students to teams/courses, so a rostered student has nothing
 * to pick. _applyClassTrack() already resolved the class's track and disabled
 * the picker; the fix hides it outright.
 *
 * The interesting part is what must NOT change:
 *   - The <select> stays in the DOM. setupEventListeners() reads it as the
 *     FIRST statement of Team Setup binding and loadSavedData() reads it
 *     unguarded on restore, so removing the node throws before the role picker
 *     and every later listener binds — total Team Setup boot failure.
 *   - Guests and unmatched students keep the VISIBLE picker. updateStartButton()
 *     gates Start on currentSpecialization, which for them is only ever set by
 *     the picker's own change handler, so hiding it strands them forever.
 *
 * A subject the teacher made (custom-subjects) has no story bucket on the
 * phone before the first lesson opens, so its students met an empty picker and
 * a Start button that stayed off. The registry knows the subject, and the class
 * is applied again once the registry has loaded: the last two tests fail with
 * app.js as it was before that.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, appSource, loadMethod, methodBody } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const app = appSource();
const index = readSource(resolve(repo, 'ar-app/index.html'), 'utf8');

// Extract _applyClassTrack's body so assertions are scoped to it.
function applyClassTrackBody() {
    const start = app.indexOf('_applyClassTrack(cls) {');
    assert.ok(start > -1, '_applyClassTrack must still exist');
    const end = app.indexOf('\n    }', start);
    return app.slice(start, end);
}

test('a rostered student\'s subject picker is hidden, not just disabled', () => {
    const body = applyClassTrackBody();
    assert.match(body, /\.specialization-selection/,
        '_applyClassTrack must reach the picker wrapper');
    assert.match(body, /hidden\s*=\s*true/, 'the wrapper must be hidden');
    assert.match(body, /style\.display\s*=\s*'none'/,
        'display:none too — `hidden` alone loses to any author display rule');
    // The pre-existing lock must remain: it is what sets the subject.
    assert.match(body, /sel\.disabled\s*=\s*true/, 'the picker must still be locked');
});

test('the select element itself is NOT removed from the markup', () => {
    // Four sites read #specialization-select and two are unguarded null
    // derefs, so deleting the node breaks Team Setup entirely.
    assert.ok(index.includes('id="specialization-select"'),
        'the select must stay in index.html');
    assert.ok(index.includes('class="specialization-selection"'),
        'the wrapper must stay so _applyClassTrack can find it');
    // The unguarded readers must still find it.
    assert.ok(app.includes("document.getElementById('specialization-select').addEventListener('change'"),
        'setupEventListeners still binds the picker unguarded — the node must exist');
    assert.ok(app.includes("document.getElementById('specialization-select').value = this.currentSpecialization"),
        'loadSavedData still reads the picker unguarded — the node must exist');
});

test('the picker is hidden ONLY on a class match, so guests keep it', () => {
    // _applyClassTrack is the only place that hides, and it is called once,
    // after the roster match. A guest or unmatched student never reaches it.
    const calls = app.match(/this\._applyClassTrack\(/g) || [];
    assert.equal(calls.length, 1, '_applyClassTrack should have exactly one caller');

    const callIdx = app.indexOf('this._applyClassTrack(matched);');
    assert.ok(callIdx > -1, 'the caller must pass the matched class');
    // The guard above the call must bail out before it for unmatched students.
    const before = app.slice(Math.max(0, callIdx - 600), callIdx);
    assert.match(before, /if \(!matched\) \{\s*this\._applyClassSettings\(null\);\s*return;\s*\}/,
        'unmatched students must return before the picker is hidden');

    // Nothing may hide the picker from the markup itself — that would strand
    // guests, whose Start button is gated on currentSpecialization.
    const wrapperTag = index.slice(index.indexOf('class="specialization-selection"') - 10,
        index.indexOf('class="specialization-selection"') + 60);
    assert.ok(!/\bhidden\b/.test(wrapperTag),
        'the wrapper must not be hidden in static markup — guests need it');
});

test('_applyClassTrack still bails out when the class has no usable track', () => {
    const body = applyClassTrackBody();
    // A class with no track, or a track that neither SCENARIOS_DATA nor the
    // subject registry knows, must leave the picker visible so the student can
    // still start.
    assert.match(body, /if \(!raw\) return;/, 'no track -> leave the picker alone');
    assert.match(body, /if \(!spec\) return;/, 'unresolvable track -> leave the picker alone');
    assert.match(body, /if \(!sel \|\| !Array\.from\(sel\.options\)/,
        'missing option -> leave the picker alone');
});

test('Start remains gated on subject + role (unchanged)', () => {
    // Guests reach Start via the picker; rostered students via the class track.
    // Either way the Start gate is untouched by an earlier fix.
    // Rewritten on purpose (18 Dec 2026): Start also waits while a role claim
    // is on its way (Codex QA on c93ea2d); the subject + role gate is the same.
    assert.ok(app.includes('btn.disabled = claiming ||\n            !(this.currentSpecialization && this.currentRole && (teamReady || this._isGuestSolo()));'),
        'the Start gate must be unchanged');
});

/** _applyClassTrack on a phone whose picker offers `options`. */
function applyTrack(track, { options, registry = [], data = { tourism: {} } }) {
    const wrap = { style: {} };
    const sel = { options: options.map((value) => ({ value })), value: '', disabled: false, closest: () => wrap };
    const document = { getElementById: (id) => (id === 'specialization-select' ? sel : null), querySelector: () => wrap };
    const window = { SubjectsRegistry: { get: (id) => (registry.includes(id) ? { id } : null) }, i18nT: (k, f) => f };
    const phone = { currentSpecialization: null, updateStartButton() {}, saveData() {}, populateScenarios() {}, getText: (t) => t };
    loadMethod(app, '_applyClassTrack', { document, window, SCENARIOS_DATA: data, localStorage: { setItem() {}, getItem: () => null } })
        .call(phone, { track });
    return { subject: phone.currentSpecialization, hidden: wrap.hidden === true };
}

test('a class of a subject the teacher made sets the subject too, before any story of it is on the phone', () => {
    const own = 'subj-electricians';
    assert.deepEqual(applyTrack(own, { options: ['tourism', own], registry: [own] }), { subject: own, hidden: true });
    assert.deepEqual(applyTrack('tourism', { options: ['tourism', own], registry: [own] }), { subject: 'tourism', hidden: true });
    // Nobody knows the subject: the student still chooses.
    assert.deepEqual(applyTrack('subj-gone', { options: ['tourism'] }), { subject: null, hidden: false });
});

test('the class is applied again when the subjects have loaded after it', () => {
    const init = methodBody(app, 'init');
    const load = init.slice(init.indexOf('SubjectsRegistry.load()'), init.indexOf('return this.loadCustomScenarios();'));
    assert.match(load, /this\.populateSubjectPicker\(\);[\s\S]*if \(this\._weekWatchClasses\?\.length\) \{\s*this\._applyClassWeek\(this\._weekWatchClasses,/);
});
