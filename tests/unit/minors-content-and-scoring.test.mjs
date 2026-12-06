/**
 * Content editing, scoring honesty and the two
 * rules gaps that let a client write (or read) what it should not.
 *
 * Each block states the defect it pins, because every one of the nine was a
 * surface that LOOKED right: the editor said "Saved!", the leaderboard awarded
 * a consensus badge, the progress page printed a confident number and a
 * confident date. Nothing threw; the values were simply not true.
 *
 *   1.   the Content Editor's Vocabulary inputs had no handler at all, so a
 *        teacher's terms were discarded on Save;
 *   2.   the consensus bonus keyed off a marker that fires on every
 *        submission, so a 2-2 split collected the "Consensus Builders" badge;
 *   3.   startTimer() ignored its argument, so the resume handed the team
 *        a fresh 30-second window every time they opened a panel;
 *   4.   the three header KPIs are AR-only, and a PAPER-arm student read
 *        0 / 0 / 0 for the whole six-week study;
 *   5.   a non-writer teammate's device counted the PRINTED TEMPLATE as
 *        student writing;
 *   6.   student-progress.html never loaded the team-size resolver, so a
 *        perfectly even three-person team was scored against a fourth seat;
 *   7.   firestore.rules had no pattern for the `P_<hex8>` pseudonym every
 *        kiosk mints, so the sync was denied silently;
 *   8.   /conditions granted `read` (and therefore LIST) to any signed-in
 *        client — the trial's allocation schedule, team names included;
 *   9.   an unknown chapter date became Date.now(), so a device-switched
 *        student saw six weeks of work all dated today.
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
const root = resolve(here, '..', '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const HUB = read('ar-app/hub.html');
const APP = read('ar-app/app.js');
const LB_SRC = read('ar-app/js/leaderboard-system.js');
const DS = read('ar-app/js/decision-system.js');
const PROGRESS = read('ar-app/student-progress.html');
const I18N = read('ar-app/js/login-i18n.js');
const RULES = read('firestore.rules');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');

/**
 * Pull one `function name(...) { ... }` out of a source file by brace
 * matching. Used to run a hub.html editor helper for real instead of asserting
 * on its text — the recurring trap on the project is a regex that matches the
 * explanatory COMMENT rather than the code.
 */
function extractFunction(src, name) {
    const at = src.indexOf(`function ${name}(`);
    assert.notEqual(at, -1, `function ${name} must exist`);
    const open = src.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
            depth--;
            if (depth === 0) return src.slice(at, i + 1);
        }
    }
    throw new Error(`unbalanced braces in ${name}`);
}

/**
 * Same brace match for a CLASS METHOD or object-literal method — `name(args) {`
 * with no `function` keyword. Anchored on a line start so a call site cannot
 * be mistaken for the definition.
 */
function extractMethod(src, name) {
    const m = new RegExp(`\\n\\s*${name}\\(([^)]*)\\)\\s*\\{`).exec(src);
    assert.ok(m, `method ${name} must exist`);
    const open = src.indexOf('{', m.index);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
            depth--;
            if (depth === 0) return src.slice(m.index, i + 1);
        }
    }
    throw new Error(`unbalanced braces in ${name}`);
}

/** deepEqual across a vm realm: same keys, same values, prototypes ignored. */
function sameShape(actual, expected, msg) {
    assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, msg);
}

// ---------------------------------------------------------------------------
// The Vocabulary panel must keep what the teacher types
// ---------------------------------------------------------------------------

test('both vocabulary inputs commit through updateVocabItem', () => {
    const fn = extractFunction(HUB, 'renderVocabEditList');
    assert.match(fn, /onchange="updateVocabItem\(\$\{index\}, 'term', this\.value\)"/,
        'the term input must write back — without a handler Save serialises the untouched scenario');
    assert.match(fn, /onchange="updateVocabItem\(\$\{index\}, 'definition', this\.value\)"/,
        'the definition input must write back too');
    // `change`, not `input`: mousedown on Save Changes blurs the field, so
    // change fires first — the Characters panel's own contract.
    assert.ok(!/oninput="updateVocabItem/.test(fn),
        'use onchange (the Characters-panel precedent), not oninput');
    assert.match(HUB, /onchange="updateEditCharacter\(/,
        'the precedent being matched must still exist');
});

test('the definition box renders a plain-string definition', () => {
    const fn = extractFunction(HUB, 'renderVocabEditList');
    // The Create New Story wizard writes `definition: '<text>'`; reading only
    // `.en` showed an empty box, and saving that empty box would erase it.
    assert.match(fn, /typeof item\.definition === 'string'/,
        'a wizard-published scenario stores definition as a bare string');
    assert.match(fn, /mcV2Escape\(defVal\)/, 'the resolved value is what gets rendered');
});

test('updateVocabItem writes term and definition, normalising the string form', () => {
    const ctx = { currentEditScenario: null };
    vm.createContext(ctx);
    vm.runInContext(extractFunction(HUB, 'updateVocabItem'), ctx);

    const mk = (vocab) => ({ locations: [{ content: { vocabulary: vocab } }] });

    // Canonical {en, el} pair.
    ctx.currentEditScenario = mk([{ term: 'old', definition: { en: 'was', el: 'ήταν' } }]);
    vm.runInContext("updateVocabItem(0, 'term', 'compressor')", ctx);
    vm.runInContext("updateVocabItem(0, 'definition', 'pumps refrigerant')", ctx);
    let v = ctx.currentEditScenario.locations[0].content.vocabulary[0];
    assert.equal(v.term, 'compressor');
    assert.equal(v.definition.en, 'pumps refrigerant');
    assert.equal(v.definition.el, 'ήταν', 'the authored Greek must survive an English edit');

    // Wizard shape: a bare string is promoted, not clobbered into a string.
    ctx.currentEditScenario = mk([{ term: 't', definition: 'plain' }]);
    vm.runInContext("updateVocabItem(0, 'definition', 'edited')", ctx);
    v = ctx.currentEditScenario.locations[0].content.vocabulary[0];
    sameShape(v.definition, { en: 'edited', el: '' });

    // Missing definition entirely.
    ctx.currentEditScenario = mk([{ term: 't' }]);
    vm.runInContext("updateVocabItem(0, 'definition', 'made')", ctx);
    sameShape(ctx.currentEditScenario.locations[0].content.vocabulary[0].definition,
        { en: 'made', el: '' });

    // Out-of-range index and unknown field are no-ops, never throws.
    ctx.currentEditScenario = mk([{ term: 't', definition: { en: 'd', el: '' } }]);
    vm.runInContext("updateVocabItem(9, 'term', 'x')", ctx);
    vm.runInContext("updateVocabItem(0, 'example', 'x')", ctx);
    v = ctx.currentEditScenario.locations[0].content.vocabulary[0];
    assert.equal(v.term, 't');
    assert.equal(v.example, undefined);
});

test('blank vocabulary rows are pruned AND the list re-rendered', () => {
    let rendered = 0;
    const ctx = {
        currentEditScenario: null,
        renderVocabEditList: () => { rendered++; },
        document: { getElementById: () => ({}) },
    };
    vm.createContext(ctx);
    vm.runInContext(extractFunction(HUB, 'pruneBlankVocabRows'), ctx);

    ctx.currentEditScenario = {
        locations: [{ content: { vocabulary: [
            { term: 'kept', definition: { en: 'a', el: '' } },
            { term: '   ', definition: { en: '', el: '' } },
            { term: 'also kept', definition: { en: 'b', el: '' } },
        ] } }],
    };
    vm.runInContext('pruneBlankVocabRows()', ctx);
    const left = ctx.currentEditScenario.locations[0].content.vocabulary;
    assert.deepEqual(left.map((v) => v.term), ['kept', 'also kept']);
    // Re-render, not a silent splice: the on-screen rows carry hard-coded
    // indexes, so a bare filter leaves removeVocabItem deleting the wrong term.
    assert.equal(rendered, 1, 'the rendered rows must be re-indexed after a prune');

    // Nothing to prune → no pointless re-render.
    rendered = 0;
    vm.runInContext('pruneBlankVocabRows()', ctx);
    assert.equal(rendered, 0);
});

test('the prune runs before the scenario is written to Firestore', () => {
    const fn = extractFunction(HUB, 'saveScenarioToFirebase');
    const prune = fn.indexOf('pruneBlankVocabRows()');
    const write = fn.indexOf("db.collection('customScenarios')");
    assert.notEqual(prune, -1, 'the save path must prune blank rows');
    assert.notEqual(write, -1);
    assert.ok(prune < write, 'pruning after the write would ship the blank chip anyway');
});

// ---------------------------------------------------------------------------
// The consensus bonus must score the votes, not the submission
// ---------------------------------------------------------------------------

function loadLB(seed = {}) {
    const win = {};
    const store = new Map(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const ctx = {
        window: win,
        localStorage,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    win.localStorage = localStorage;
    ctx.globalThis = ctx;
    vm.runInNewContext(LB_SRC, ctx);
    return win;
}

const submitted = { eventType: 'writing_submission', data: { wordCount: 120, locationIndex: 0 } };

test('a split decision does NOT earn the consensus bonus or badge', () => {
    const LB = loadLB().LeaderboardSystem;
    const metrics = LB._deriveSessionMetrics({}, [
        submitted,
        // The always-true marker the old code keyed off. It must no longer
        // decide anything on its own.
        { eventType: 'location_consensus', data: { locationIndex: 0, consensus_reached: true } },
        { eventType: 'decision_made', data: { locationIndex: 0, consensusReached: false } },
    ]);
    assert.equal(metrics.consensusReached, false,
        'the app itself scored this decision consensusReached:false');
    const badge = LB.ACHIEVEMENTS.consensus_builders;
    assert.equal(badge.condition(metrics), false, '"Consensus Builders" must not be awarded');
    const withBonus = LB.calculateCompositeScore({ ...metrics, consensusReached: true });
    const without = LB.calculateCompositeScore(metrics);
    assert.equal(withBonus - without, LB.METRICS_WEIGHTS.consensusBonus,
        'the 15-point bonus is exactly what the split team no longer collects');
});

test('unanimous decisions still earn it', () => {
    const LB = loadLB().LeaderboardSystem;
    const metrics = LB._deriveSessionMetrics({}, [
        submitted,
        { eventType: 'decision_made', data: { locationIndex: 0, consensusReached: true } },
        { eventType: 'cases_negotiation', data: { locationIndex: 1, consensusReached: true } },
    ]);
    assert.equal(metrics.consensusReached, true);
    assert.equal(LB.ACHIEVEMENTS.consensus_builders.condition(metrics), true);
});

test('EVERY decision must be unanimous, not just one of them', () => {
    const LB = loadLB().LeaderboardSystem;
    const metrics = LB._deriveSessionMetrics({}, [
        submitted,
        { eventType: 'decision_made', data: { locationIndex: 0, consensusReached: true } },
        { eventType: 'decision_made', data: { locationIndex: 1, consensusReached: false } },
    ]);
    assert.equal(metrics.consensusReached, false);
});

test('a bare consensus_reached event IS the claim, not a missing field', () => {
    // la-module#trackConsensusReached fires only when consensus was reached,
    // and its payload carries no `consensusReached` key. Demanding one would
    // score the single event that means "they agreed" as a disagreement.
    const LB = loadLB().LeaderboardSystem;
    const m = LB._deriveSessionMetrics({}, [
        submitted,
        { eventType: 'consensus_reached', data: { decisionId: 'd1', isUnanimous: true } },
    ]);
    assert.equal(m.consensusReached, true);
    // And the same predicate in the module the leaderboard mirrors.
    const LA = read('ar-app/analytics/la-module.js');
    const at = LA.indexOf('getConsensusReached(locationIndex)');
    assert.notEqual(at, -1);
    const fn = LA.slice(at, at + 1600);
    assert.match(fn, /e\.eventType === 'consensus_reached' \|\|/,
        'la-module and leaderboard-system must not disagree about what consensus is');
});

test('with no decision points at all, a joint submission is tacit consensus', () => {
    const LB = loadLB().LeaderboardSystem;
    // Mirrors la-module#getConsensusReached so the two never disagree.
    assert.equal(LB._deriveSessionMetrics({}, [submitted]).consensusReached, true);
    assert.equal(LB._deriveSessionMetrics({}, []).consensusReached, false);
});

// ---------------------------------------------------------------------------
// The discuss clock resumes; it does not restart
// ---------------------------------------------------------------------------

test('startTimer takes the seconds it is handed', () => {
    assert.match(DS, /startTimer\(seconds\)\s*\{/, 'the argument must exist to be honoured');
    assert.ok(!/startTimer\(\)\s*\{[\s\S]{0,200}?this\.discussionTime = 30;/.test(DS),
        'the argument-less hard reset to 30 is the defect');
    const body = extractMethod(DS, 'startTimer');
    assert.match(body, /this\.stopTimer\(\);/,
        'a second interval on one counter would burn the window at double speed');
    assert.match(body, /Number\.isFinite\(n\) && n > 0/);
    // The cap is the window in force for the CURRENT decision (a class may
    // set 10 to 60 s), falling back to the 30 s default.
    assert.match(body, /const full = this\.discussionWindowSeconds \|\| DISCUSSION_WINDOW_SECONDS;/);
    assert.match(body, /Math\.min\(full, Math\.ceil\(n\)\)/,
        'a resume can never be longer than the full window');
});

test('the resume site passes the remaining seconds and they are used', () => {
    assert.match(DS, /this\.startTimer\(this\.discussionTime\);/,
        'the resume must still pass what is left of the clock');
    // Evaluate the seeding expression the way startTimer does, against the
    // window in force for the decision (`full`; undefined is the default).
    const seed = (seconds, window) => {
        const full = window || 30;
        const n = Number(seconds);
        return (Number.isFinite(n) && n > 0) ? Math.min(full, Math.ceil(n)) : full;
    };
    assert.equal(seed(12), 12, 'a panel-opening team resumes at 12s, not a fresh 30');
    assert.equal(seed(11.2), 12, 'partial seconds round up, never down to a shorter window');
    assert.equal(seed(undefined), 30, 'a fresh decision still gets the full window');
    assert.equal(seed(0), 30);
    assert.equal(seed(-5), 30);
    assert.equal(seed(999), 30, 'clamped to the window');
    assert.equal(seed(999, 30), 30, 'clamped to a 30 s class window');
    assert.equal(seed(999, 60), 60, 'clamped to a 60 s class window, not to 30');
    assert.equal(seed(45, 60), 45, 'a 45 s remainder in a 60 s class is not cut to 30');
    assert.equal(seed(undefined, 20), 20, 'a fresh decision in a 20 s class gets 20');
    assert.equal(seed(25, 20), 20, 'and no resume there can exceed 20');
});

test('the 30-second default has ONE definition, and each decision ONE window', () => {
    assert.match(DS, /const DISCUSSION_WINDOW_SECONDS = 30;/);
    // A class setting replaces the default only through the one resolver,
    // which clamps to 10..60 and falls back to the constant.
    assert.match(DS, /const DISCUSSION_WINDOW_MIN_SECONDS = 10;/);
    assert.match(DS, /const DISCUSSION_WINDOW_MAX_SECONDS = 60;/);
    const at = DS.indexOf('static resolveDiscussionWindowSeconds() {');
    assert.notEqual(at, -1, 'the resolver must exist');
    const resolver = DS.slice(at, DS.indexOf('\n    }\n', at));
    assert.match(resolver, /return DISCUSSION_WINDOW_SECONDS;/);
    assert.match(resolver, /n >= DISCUSSION_WINDOW_MIN_SECONDS && n <= DISCUSSION_WINDOW_MAX_SECONDS/);
    assert.match(resolver, /\? n : DISCUSSION_WINDOW_SECONDS;/);
    assert.match(DS, /this\.discussionWindowSeconds = DecisionSystem\.resolveDiscussionWindowSeconds\(\);/,
        'a fresh decision resolves its window once');
    assert.match(DS, /discussionTime: \(this\.discussionWindowSeconds \|\| DISCUSSION_WINDOW_SECONDS\) - this\.discussionTime/,
        'the "time spent discussing" analytic measures against the same window');
    // Strip comments before counting, or the pattern matches its own explanation.
    const code = DS.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const bare = code.match(/discussionTime = 30\b/g) || [];
    assert.equal(bare.length, 0, 'no site may re-hardcode the window');
});

// ---------------------------------------------------------------------------
// A PAPER-arm student is told the truth, not three zeros
// ---------------------------------------------------------------------------

test('the KPI grid is hidden for paper students and replaced with a reason', () => {
    assert.match(PROGRESS, /id="progress-stat-grid"/, 'the grid needs a handle to hide');
    assert.match(PROGRESS, /id="progress-paper-note" hidden/,
        'the note ships hidden and is revealed only for the paper arm');
    const fn = extractFunction(PROGRESS, 'applyPaperArmHeader');
    assert.match(fn, /if \(!isPaperArmStudent\(\)\) return;/);
    assert.match(fn, /grid\.hidden = true;/);
    // The grid's inline `display: grid` outranks `[hidden] { display: none }`,
    // so the attribute alone left the three zeros on screen.
    assert.match(fn, /grid\.style\.display = 'none';/);
    assert.match(fn, /note\.hidden = false;/);
    assert.match(PROGRESS, /applyPaperArmHeader\(\);/, 'and it must actually be called');
});

test('the paper-arm test has ONE definition on the page', () => {
    const fn = extractFunction(PROGRESS, 'isPaperArmStudent');
    assert.match(fn, /PAPER_ASYMMETRIC/);
    assert.match(fn, /PAPER_SYMMETRIC/);
    assert.match(fn, /'paper'\) === '1'/, 'the ?paper=1 override must survive the extraction');
    // Strip comments first: the file explains the paper-arm check in prose more
    // than once, and a naive count matches the explanation.
    const code = PROGRESS.replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const inline = code.match(/=== 'PAPER_ASYMMETRIC'/g) || [];
    assert.equal(inline.length, 1,
        'the two hand-rolled copies of the check are what would drift');
    assert.equal((code.match(/isPaperArmStudent\(\)/g) || []).length, 4,
        'one definition, called from the header, the tabs and the standings');
});

test('the note is bilingual', () => {
    const at = I18N.indexOf("'progress.paper.kpiNote'");
    assert.notEqual(at, -1, 'the key must exist in the shared i18n map');
    const line = I18N.slice(at, I18N.indexOf('\n', at));
    assert.match(line, /en: '[^']+'/);
    assert.match(line, /el: '/, 'Greek is not optional on this project');
    assert.ok(/[Ͱ-Ͽ]/.test(line), 'the Greek value must actually be Greek');
});

// ---------------------------------------------------------------------------
// The printed template is scaffolding, not student writing
// ---------------------------------------------------------------------------

test('the finalize stash carries the writer\'s own word count', () => {
    const at = APP.indexOf("this.responses[data.scenarioId][stashKey] = data.responseText;");
    assert.notEqual(at, -1, 'the team-text stash must still exist');
    const near = APP.slice(at, at + 1400);
    assert.match(near, /stashKey \+ '__userWords'/,
        'responseText is the SERIALIZED template on this device — it cannot be counted');
    assert.match(near, /Number\(data\.wordCount\)/,
        'the pending doc already carries the user-content-only count');
});

test('_userContentWordCount prefers the stashed count over the serialized text', () => {
    const serialized = 'CHAIN OF EVENTS: first the unit tripped STEP 1 checked the ' +
        'thermostat STEP 2 measured the superheat RECOMMENDATION: replace the ' +
        'contactor SIGNED: the team';
    const stashedWords = 6;
    const LB = loadLB({
        'marsvet-responses': {
            'hvac-refrigeration-01': {
                'hvac-refrigeration-01-loc0': serialized,
                'hvac-refrigeration-01-loc0__userWords': stashedWords,
            },
        },
    }).LeaderboardSystem;
    assert.ok(serialized.split(/\s+/).length > 20, 'the template really is much longer');
    assert.equal(LB._userContentWordCount('hvac-refrigeration-01'), stashedWords,
        'a teammate must report the same number as the writer, not the template');
});

test('the sibling key is never counted as a station of its own', () => {
    const LB = loadLB({
        'marsvet-responses': {
            s: { 's-loc0': 'one two three', 's-loc0__userWords': 3 },
        },
    }).LeaderboardSystem;
    assert.equal(LB._userContentWordCount('s'), 3, 'not 6 — the key must be skipped');
});

test('the structured and plain-textarea paths are unchanged', () => {
    const LB = loadLB({
        'marsvet-responses': {
            s: {
                's-loc0': 'SERIALIZED TEMPLATE PROSE HERE with the answer',
                's-loc0__structured': { fields: ['alpha beta', 'gamma'], checks: [true] },
                's-loc1': 'a plain textarea draft',
            },
        },
    }).LeaderboardSystem;
    // 3 structured field words + 4 textarea words.
    assert.equal(LB._userContentWordCount('s'), 7);
});

// ---------------------------------------------------------------------------
// A three-person team is scored against three seats
// ---------------------------------------------------------------------------

test('student-progress.html loads the team-size resolver before the leaderboard', () => {
    const ts = PROGRESS.indexOf('js/team-size.js');
    const lb = PROGRESS.indexOf('js/leaderboard-system.js');
    assert.notEqual(ts, -1, 'without it TeamSize.capacity() silently defaults to 4 seats');
    assert.notEqual(lb, -1);
    assert.ok(ts < lb, 'the resolver must be defined before the module that reads it');
});

test('an even three-person team scores a perfect turn balance', () => {
    const win = loadLB({ 'marsvet-team': { teamId: 't1', maxSize: 3 } });
    // Same resolver the page now loads.
    win.TeamSize = { capacity: () => 3 };
    const LB = win.LeaderboardSystem;
    assert.equal(LB._giniTurnBalance([5, 5, 5]), 1,
        'three equal voices in a three-seat team is balance, not 0.75');

    // And the consequence the student actually saw: normalize(0.5, 1.0).
    assert.equal(LB.normalize(LB._giniTurnBalance([5, 5, 5]), 0.5, 1.0), 100);
    win.TeamSize = { capacity: () => 4 };
    assert.equal(LB.normalize(LB._giniTurnBalance([5, 5, 5]), 0.5, 1.0), 50,
        'the flat 50% cap the missing module produced');
});

test('a silent teammate still counts against a four-seat team', () => {
    const win = loadLB({ 'marsvet-team': { teamId: 't1', maxSize: 4 } });
    win.TeamSize = { capacity: () => 4 };
    const LB = win.LeaderboardSystem;
    assert.ok(LB._giniTurnBalance([5, 5, 5]) < 1,
        'capacity for scoring: an absent fourth member must not be normalised away');
});

// ---------------------------------------------------------------------------
// The rules must accept the pseudonym the kiosks actually mint
// ---------------------------------------------------------------------------

test('firestore.rules accepts the P_<hex8> paper pseudonym', () => {
    const at = RULES.indexOf('function isOpaqueToken(v)');
    assert.notEqual(at, -1);
    const fn = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.match(fn, /\^P_\[0-9a-f\]\{8\}\$/,
        'every kiosk identity write was denied without it — inside a catch, on an unwatched page');
    // The minting shape the rules pattern has to match, read from the source.
    assert.match(PSEUDO, /const pseudoId = 'P_' \+ internalId\.slice\(2\);/);
    assert.match(PSEUDO, /\^k_\[0-9a-f\]\{8\}\$/, 'derived from the k_<hex8> identity key');
    assert.match(fn, /\^k_\[0-9a-f\]\{8\}\$/, 'and that key is itself still allowed');
});

test('widening the allowlist did not turn it into a wildcard', () => {
    const at = RULES.indexOf('function isOpaqueToken(v)');
    const fn = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.ok(!/\.\*/.test(fn), 'no catch-all pattern');
    assert.ok(!/\^P_\.\+/.test(fn), 'the paper hash pattern must be hex, not free text');
    assert.ok(!/\^P_\[0-9a-f\]\+/.test(fn), 'and a fixed width, so it cannot absorb a name');
});

// ---------------------------------------------------------------------------
// /conditions is the allocation schedule
// ---------------------------------------------------------------------------

test('/conditions is not readable by a signed-in student', () => {
    const at = RULES.indexOf('match /conditions/{conditionId}');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, RULES.indexOf('}', RULES.indexOf('allow create', at)));
    assert.match(block, /allow read: if isTeacher\(\);/,
        'read covers LIST — any anonymous student could enumerate every team\'s arm');
    assert.ok(!/allow read: if request\.auth != null;/.test(block));
    // create stays open to the student device (setCondition() writes it),
    // signed in: condition-system.js signs in through ensureAuth first.
    assert.match(block, /allow create: if request\.auth != null &&/);
});

test('nothing in the client tree reads the collection it just lost read on', () => {
    for (const f of ['ar-app/js/condition-system.js', 'ar-app/app.js', 'ar-app/hub.html']) {
        const src = read(f);
        const reads = src.match(/collection\('conditions'\)\s*\.\s*(get|onSnapshot|where|doc)/g) || [];
        assert.deepEqual(reads, [], `${f} must not read /conditions`);
    }
    assert.match(read('ar-app/js/condition-system.js'), /collection\('conditions'\)\.add\(/,
        'the write is the only client use, and it still works');
});

// ---------------------------------------------------------------------------
// An unknown date is not "today"
// ---------------------------------------------------------------------------

test('the team-submission truth carries when the team submitted', () => {
    const fn = extractMethod(LB_SRC, 'primeTeamSubmissionTruth');
    assert.match(fn, /Number\(d\.submittedAt\)/,
        'the teamDrafts doc already records submittedAt at finalize time');
    assert.match(fn, /submittedAt: cur\.submittedAt/, 'and it must reach the map');
    // Latest station wins: that is when the SCENARIO was completed.
    assert.match(fn, /at > cur\.submittedAt/);
    assert.match(APP, /submittedAt: Date\.now\(\)/, 'the producer must still write it');
});

test('chapters with no known date carry null, never Date.now()', () => {
    const at = PROGRESS.indexOf('const chapters = [];');
    assert.notEqual(at, -1);
    const build = PROGRESS.slice(at, PROGRESS.indexOf('const setStat', at));
    assert.ok(!/Date\.now\(\)/.test(build),
        'a fabricated date is a claim, not a placeholder');
    assert.match(build, /timestamp: r\.timestamp \|\| null/);
    assert.match(build, /timestamp: null/, 'marker-only completions have no date at all');
    assert.match(build, /timestamp: c\.timestamp \|\| null/);
});

test('the row prints the status alone when the date is unknown', () => {
    const fn = extractFunction(PROGRESS, 'renderChapters');
    assert.match(fn, /ch\.timestamp == null \? NaN : ch\.timestamp/);
    assert.match(fn, /isNaN\(chDate\.getTime\(\)\) \? '' :/);
    assert.match(fn, /\$\{dateStr \? `\$\{statusLabel\} • \$\{dateStr\}` : statusLabel\}/,
        'no dangling bullet when there is no date to print');
});

test('a synthesized chapter uses the team date when one exists', () => {
    const at = PROGRESS.indexOf('fromTeamTruth: true');
    assert.notEqual(at, -1);
    const near = PROGRESS.slice(at - 900, at);
    assert.match(near, /typeof t\.submittedAt === 'number' && t\.submittedAt > 0/);
    assert.ok(!/timestamp: null,\s*\n\s*fromTeamTruth/.test(PROGRESS),
        'the flat null is what produced "every chapter finished today"');
});
