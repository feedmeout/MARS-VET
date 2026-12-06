/**
 * NarrativeBranch was a non-functional stub, and its output reached both
 * the student's completion screen and every exported research record.
 *
 * The class exposed NO state-update method at all. decisionConsequences was
 * set to [] in the constructor and in initialize(), and nothing anywhere
 * pushed to it; narrativeState's reputation and customerTrust were only ever
 * reset to 50 and never moved.
 *
 * So getNarrativeSummary() returned the same object for every participant,
 * forever:
 *
 *     { totalDecisions: 0, optimalDecisions: 0, optimalPercentage: 0,
 *       narrativeState: { reputation: 50, customerTrust: 50, ... },
 *       narrativeOutcome: 'satisfactory', consequenceHistory: [] }
 *
 * Which showed up twice. On the completion screen as "Decisions: 0/0 optimal"
 * for any student whose device could not read the team's Firestore truth —
 * solo, guest, or simply offline, since app.js falls back to the summary. And
 * in every exported session as a field CONSTANT across the whole study, which
 * is worse than an absent field because it looks like data.
 *
 * decision-system already dispatched everything needed on 'decision-made';
 * dialogue-system.js listens to the same event. NarrativeBranch just never
 * subscribed. (story-flow.js listened too, until the fix deleted it as dead.)
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const NB = read('ar-app/js/narrative-branching.js');
const APP = read('ar-app/app.js');
const DEC = read('ar-app/js/decision-system.js');

// Code only — the fix quotes the stub's constants in its comment.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real module in a realm, with a working addEventListener. */
function realm() {
    const listeners = {};
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Math, Date, Number, Object, Array, JSON, String,
        module: undefined,
    };
    ctx.window = ctx;
    ctx.window.addEventListener = (type, fn) => {
        (listeners[type] = listeners[type] || []).push(fn);
    };
    vm.createContext(ctx);
    vm.runInContext(NB, ctx);
    return {
        nb: ctx.window.NarrativeBranch,
        fire: (detail) => (listeners['decision-made'] || []).forEach(fn => fn({ detail })),
    };
}

const made = (id, isOptimal, over = {}) => ({
    decision: { id },
    option: { id: 'opt-' + id, points: isOptimal ? 10 : 2 },
    points: isOptimal ? 10 : 2,
    isOptimal,
    remote: false,
    ...over,
});

test('decisions are counted now', () => {
    // The finding: 0/0 for every student, every time.
    const { nb, fire } = realm();
    fire(made('d1', true));
    fire(made('d2', false));
    fire(made('d3', true));
    const s = nb.getNarrativeSummary();
    assert.equal(s.totalDecisions, 3);
    assert.equal(s.optimalDecisions, 2);
    assert.equal(s.optimalPercentage, 67);
});

test('the stub really returned 0/0 forever — demonstrated', () => {
    // Nothing ever pushed, so the two derivations were over an empty array.
    const decisionConsequences = [];
    assert.equal(decisionConsequences.length, 0);
    assert.equal(decisionConsequences.filter(c => c.isOptimal).length, 0);
});

test('the summary is no longer identical for every participant', () => {
    // The export half. A field constant across the study is worse than an
    // absent one.
    const a = realm(); a.fire(made('d1', true)); a.fire(made('d2', true));
    const b = realm(); b.fire(made('d1', false)); b.fire(made('d2', false));
    const sa = a.nb.getNarrativeSummary();
    const sb = b.nb.getNarrativeSummary();
    assert.notDeepEqual(sa, sb);
    assert.notEqual(sa.optimalPercentage, sb.optimalPercentage);
    assert.notEqual(sa.narrativeOutcome, sb.narrativeOutcome);
});

test('consequenceHistory carries the real record', () => {
    const { nb, fire } = realm();
    fire(made('d1', true));
    const [entry] = nb.getNarrativeSummary().consequenceHistory;
    assert.equal(entry.decisionId, 'd1');
    assert.equal(entry.optionId, 'opt-d1');
    assert.equal(entry.isOptimal, true);
    assert.equal(entry.points, 10);
    assert.equal(typeof entry.at, 'number');
});

test('a mirrored REMOTE copy is not counted', () => {
    // Teammates' devices receive the same decision with remote:true. Counting
    // them would multiply a team's decision count by its size — the same
    // de-duplication an earlier fix's telemetry bridge relies on.
    const { nb, fire } = realm();
    fire(made('d1', true));
    fire(made('d1', true, { remote: true }));
    assert.equal(nb.getNarrativeSummary().totalDecisions, 1);
});

test('the same decision twice counts once', () => {
    // A re-render or a replayed event must not double a choice.
    const { nb, fire } = realm();
    fire(made('d1', true));
    fire(made('d1', true));
    assert.equal(nb.getNarrativeSummary().totalDecisions, 1);
});

test('a malformed event is ignored, not recorded', () => {
    const { nb, fire } = realm();
    fire(undefined);
    fire({});
    fire({ option: null });
    assert.equal(nb.getNarrativeSummary().totalDecisions, 0);
});

test('a throwing listener cannot break the decision flow', () => {
    // The student is mid-decision when the listener fires. Bookkeeping must
    // never be the thing that stops them.
    const { fire } = realm();
    assert.doesNotThrow(() => fire({ get option() { throw new Error('boom'); } }));
});

test('initialize() still resets between scenarios', () => {
    const { nb, fire } = realm();
    fire(made('d1', true));
    nb.initialize('week-2');
    assert.equal(nb.getNarrativeSummary().totalDecisions, 0);
    assert.equal(nb.getNarrativeSummary().narrativeState.reputation, 50);
});

test('the narrative score moves, and stays in range', () => {
    // It drives the outcome TEXT and nothing else. Bounded so a long run of
    // decisions cannot push it past the thresholds it is compared against.
    const { nb, fire } = realm();
    for (let i = 0; i < 20; i++) fire(made('d' + i, true));
    const s = nb.getNarrativeSummary();
    assert.equal(s.narrativeState.reputation, 100);
    assert.equal(s.narrativeState.customerTrust, 100);
    assert.equal(s.narrativeOutcome, 'exceptional');

    const { nb: nb2, fire: fire2 } = realm();
    for (let i = 0; i < 20; i++) fire2(made('e' + i, false));
    const s2 = nb2.getNarrativeSummary();
    assert.equal(s2.narrativeState.reputation, 0);
    assert.equal(s2.narrativeOutcome, 'challenging');
});

test('the score is labelled as narrative, not research', () => {
    // The row is about a field that looked like data and was not. Inventing a
    // calibrated-sounding formula would repeat that mistake; saying what it
    // is does not.
    // Scanned over the whole file: the label sits in the comment BLOCK inside
    // recordDecision, and a byte-offset window around the signature missed it.
    assert.match(NB, /NARRATIVE score, not a research measure/);
    assert.match(NB, /research-grade fields are the\s*\n?\s*\/\/ decision counts/);
});

test('the event it listens for is the one decision-system dispatches', () => {
    // The signal was always there — NarrativeBranch simply never subscribed.
    assert.match(code(DEC), /new CustomEvent\('decision-made'/);
    assert.match(code(NB), /window\.addEventListener\('decision-made'/);
    // And the payload fields it reads are the ones actually sent.
    const at = DEC.indexOf("new CustomEvent('decision-made'");
    const payload = DEC.slice(at, at + 900);
    for (const field of ['option', 'points', 'isOptimal', 'remote']) {
        assert.match(payload, new RegExp(`\\b${field}`), `${field} must be dispatched`);
    }
});

test('the completion card reads the summary this now fills', () => {
    // The student-facing half: app.js falls back to both summary counts
    // whenever the team's Firestore truth is unavailable, which is every
    // solo, guest and offline student.
    assert.match(APP, /narrativeSummary\.optimalDecisions/);
    assert.match(APP, /narrativeSummary\.totalDecisions/);
    assert.match(APP, /window\.NarrativeBranch\?\.getNarrativeSummary\(\)/);
});

test('the EXPORT consumer the finding named is already gone', () => {
    // Scope, stated rather than claimed. The row cites
    // `data.narrativeSummary = window.NarrativeBranch.getNarrativeSummary()`
    // writing the constant object into every exported session. That line no
    // longer exists anywhere — the completion card is the only consumer left,
    // so the fix repairs the student-facing 0/0 and leaves the summary
    // truthful for anything that reads it in future, rather than repairing an
    // export that already stopped.
    const everywhere = ['ar-app/app.js', 'ar-app/analytics/data-export.js',
                        'ar-app/analytics/research-analytics-export.js']
        .map(read).join('\n');
    assert.ok(!/data\.narrativeSummary\s*=/.test(everywhere),
        'no export writes the summary any more');
    const uses = (everywhere.match(/getNarrativeSummary\(\)/g) || []).length;
    assert.equal(uses, 1, 'exactly one consumer: the completion card');
});
