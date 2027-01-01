/**
 * Two classroom messages that said something untrue (Codex QA, 18 Dec 2026).
 *
 * 1. The teacher's card read "Drafting · 140 words" for an HVAC week 1 report
 *    nobody had typed in: the live draft's text serialises the whole template,
 *    its printed labels and placeholders included. The card now counts what
 *    the team typed: the blanks (teamDrafts.fields) on a template, the whole
 *    text when there is no template. The stored draft and every research
 *    measure are unchanged. The "no writing activity" card of the Needs
 *    attention panel, on the same page, went on counting the template ("Word
 *    count so far: 143" beside "Drafting · 6 words"); it reads the typed words
 *    since 25 Dec 2026 (1 of the tests below fails without that change).
 * 2. At the last station, Continue with a report missing took a non-Recorder
 *    back with "One report left" and "finish it", when no report had been
 *    sent and they cannot type one. The rule is unchanged (a scenario does
 *    not complete with a report missing; anyone may move on); the message
 *    now counts the reports and says who writes them.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { appSource, loadMethod, methodBody } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readSource(resolve(here, '..', '..', rel), 'utf8');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const APP = appSource();

// ─── 1. The teacher's drafting card ─────────────────────────────────────────

/** The feed's teamDrafts mapper (attention-queue.js), as it runs on a doc. */
const toEntry = (() => {
    const head = "subscribeByTeam(db, 'teamDrafts', teamChunks, function (doc) {";
    const at = AQ.indexOf(head);
    assert.notEqual(at, -1, 'the teamDrafts mapper moved');
    const body = AQ.slice(at + head.length, AQ.indexOf('}, function (rows)', at));
    return new Function('doc', body);
})();
const entry = (data) => toEntry({ id: 'd1', data: () => data });

/** A function of attention-queue.js, by name. */
const methodText = (src, name) => {
    const at = src.indexOf(`    function ${name}(`);
    assert.notEqual(at, -1, name);
    return src.slice(at, src.indexOf('\n    }\n', at) + 7);
};

const status = (drafts) => loadMethod(DASH, '_teamWritingStatus').call(
    { _teamLessonDrafts: () => drafts }, { hasProgress: false });

// The HVAC week 1 template's text with every blank empty: labels and
// placeholders only (abridged).
const TEMPLATE = 'INSPECTION REPORT Technician: ___ Date: ___ Equipment: ___ Finding 1: ___ Evidence: ___ Recommended action: ___';

test('an untouched template is not drafting, however many words its labels have', () => {
    const e = entry({ teamId: 'T1', text: TEMPLATE, fields: ['', '', '', '', '', ''], updatedAt: 10 });
    assert.ok(e.words > 10, 'the rail still counts the text as it did');
    assert.equal(e.typedWords, 0);
    assert.deepEqual(status([e]), { state: 'not-started', words: 0, sent: 0 });
});

test('a partly filled template counts only the words in its blanks', () => {
    const e = entry({ teamId: 'T1', text: TEMPLATE.replace('Finding 1: ___', 'Finding 1: oil stain on the valve'),
        fields: ['', '', '', 'oil stain on the valve', '', ''], updatedAt: 10 });
    assert.deepEqual(status([e]), { state: 'drafting', words: 5, sent: 0 });
});

test('the "no writing activity" card names the same words as the team\'s card', () => {
    const now = Date.now();
    const idle = methodText(AQ, 'isHelpFixedTeam') + methodText(AQ, 'evalIdleWriter');
    const of = (data) => {
        const e = entry({ teamId: 'T1', updatedAt: now - 6 * 60000, ...data });
        const cards = new Function('caches', 'sessionIsOpen', 'IDLE_WRITER_THRESHOLD_MIN', 'currentLang', `${idle}\nreturn evalIdleWriter;`)(
            { teamDrafts: [e] }, () => true, 5, () => 'en')({ startTime: new Date(now - 20 * 60000).toISOString() }, [{ id: 'T1', name: 'Team A' }], now);
        return [cards.length, cards[0].tokens.wordCount, String(status([e]).words)];
    };
    assert.deepEqual(of({ text: TEMPLATE, fields: ['', '', '', 'oil stain on the valve', '', ''] }), [1, '5', '5']);
    assert.deepEqual(of({ text: 'We found a leak near the condenser.' }), [1, '7', '7'], 'free writing: the whole text');
});

test('free writing counts its whole text, as before', () => {
    const e = entry({ teamId: 'T1', text: 'We found a leak near the condenser.', updatedAt: 10 });
    assert.deepEqual(status([e]), { state: 'drafting', words: 7, sent: 0 });
});

test('a sent report shows its submitted word count, as before', () => {
    const e = entry({ teamId: 'T1', text: TEMPLATE, fields: ['', '', '', 'oil stain', '', ''], submitted: true, wordCount: 42, updatedAt: 10 });
    assert.deepEqual(status([e]), { state: 'submitted', words: 42, sent: 0 });
});

// ─── 2. The message at the last station ─────────────────────────────────────

/** proceedAfterWriting at the last station over a stub app. */
async function lastStation({ submitted, writes, seat = 'recorder' }) {
    const alerts = [];
    const ctx = {
        window: { i18nT: (k, fallback) => fallback },
        mvAlert: (msg, opts) => alerts.push({ msg, title: opts && opts.title }),
        console: { log() {}, warn() {}, error() {} },
        Promise, Array, Object, String, Number, Math,
    };
    vm.createContext(ctx);
    const proceed = vm.runInContext(`(async function () ${methodBody(APP, 'proceedAfterWriting')})`, ctx);
    const first = vm.runInContext(`(async function () ${methodBody(APP, '_firstUnfinishedWritingLocation')})`, ctx);
    const self = {
        currentScenario: { id: 's', locations: [{ writingTask: {} }, { writingTask: {} }] },
        currentLocationIndex: 1,
        responses: { s: {} },
        _unsubscribeTeamDraft() {}, _hideUndoStrips() {}, _advanceNarrativeToStation() {},
        _fetchTeamCompletionTruth: async () => null,
        _resolveLocationResponse: (_r, idx) => (submitted.includes(idx) ? { text: 'work' } : null),
        _isDesignatedWriter: () => writes,
        // Who holds the Recorder's seat at the station (js/recorder-seat.js).
        _seatHolder: () => seat,
        _roleLabel: vm.runInContext(`(function (role) ${methodBody(APP, '_roleLabel')})`, ctx),
        currentLanguage: 'en',
        showCompletion() { throw new Error('completed with a report missing'); },
        showScreen() {}, renderCurrentLocation() {},
    };
    self._firstUnfinishedWritingLocation = first.bind(self);
    await proceed.call(self);
    return { alert: alerts[0], at: self.currentLocationIndex };
}

test('no report sent: a non-Recorder hears that two are left and that the Recorder writes them', async () => {
    const r = await lastStation({ submitted: [], writes: false });
    assert.equal(r.at, 0, 'back to the first station without a report');
    assert.equal(r.alert.title, '2 reports left');
    assert.match(r.alert.msg, /2 reports to send/);
    assert.match(r.alert.msg, /The Recorder writes them/);
    assert.doesNotMatch(r.alert.msg, /finish it/);
});

test('one report missing: the Recorder is told to finish it, a teammate to help the Recorder', async () => {
    const rec = await lastStation({ submitted: [1], writes: true });
    assert.equal(rec.alert.title, 'One report left');
    assert.match(rec.alert.msg, /finish it/);
    const mate = await lastStation({ submitted: [1], writes: false });
    assert.equal(mate.alert.title, 'One report left');
    assert.match(mate.alert.msg, /The Recorder writes it: tell them what your role found/);
});

test('a teammate holds the Recorder\'s seat: the message names them, not the Recorder', async () => {
    // The seat passes from a Recorder who is away or not in the research
    // (18 Dec 2026); "The Recorder writes them" sent the team to the wrong
    // student.
    const r = await lastStation({ submitted: [], writes: false, seat: 'critic' });
    assert.match(r.alert.msg, /The Critic writes them: tell them what your role found/);
    const one = await lastStation({ submitted: [1], writes: false, seat: 'narrator' });
    assert.match(one.alert.msg, /The Narrator writes it/);
});

test('every new message exists in English and Greek', () => {
    const i18n = read('ar-app/js/login-i18n.js');
    for (const key of ['app.reportsStillMissingTitle', 'app.reportsStillMissing', 'app.reportStillMissingTeam', 'app.reportsStillMissingTeam']) {
        const at = i18n.indexOf(`'${key}'`);
        assert.ok(at > -1, key);
        const entry = i18n.slice(at, i18n.indexOf('},', at));
        assert.match(entry, /en: '/);
        assert.match(entry, /el: '[^']*[Ͱ-Ͽ]/);
    }
});
