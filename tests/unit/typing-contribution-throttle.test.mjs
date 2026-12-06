/**
 * Every keystroke fired a persisted CASES contribution.
 *
 * trackTypingActivity is bound to the writing textarea's `input` event, so it
 * runs once per character typed. Inside it, recordTurn was already throttled
 * to one turn per 5 seconds — but the CASES call sat OUTSIDE that guard:
 *
 *     if (!this.lastTypingTime || (now - this.lastTypingTime > 5000)) {
 *         this.recordTurn(role, 'typing');          // throttled
 *     }
 *     ...
 *     window.CASES.trackCollaborativeContribution(role, 'typing', {...});  // not
 *
 * So one sentence produced dozens of persisted `collaborative_contribution`
 * events, each incrementing contributionCount and adding a fresh count of the
 * WHOLE textarea to wordsContributed. Both the research log and the
 * collaboration metrics were dominated by typing noise.
 *
 * Both now share the one 5s guard — the existing definition of a "turn" in
 * collaboration-ui.js, reused rather than inventing a second cadence.
 *
 * `Date.now` is stubbed through the VM context so the 5s window can be
 * crossed deterministically; no fake-timer library is involved.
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

// Same loader shape as grading-summary-copy.test.mjs, plus a controllable
// clock and a CASES spy.
function loadCollabUI() {
    const contributions = [];
    let clock = 1_000_000;

    // The turn-history chip list is real DOM in collaboration-ui.js: recordTurn
    // appends a chip and then trims with `while (history.children.length > 10)`.
    // A stub without `children` throws there — the same class of harness gap
    // as an earlier fix's no-op update() fake, so it is modelled rather than stubbed away.
    const makeEl = () => {
        const el = {
            className: '', id: '', innerHTML: '', textContent: '',
            style: {}, dataset: {}, children: [],
            classList: { add() {}, remove() {}, contains: () => false },
            addEventListener() {},
            appendChild(child) { el.children.push(child); return child; },
            removeChild(child) {
                const i = el.children.indexOf(child);
                if (i >= 0) el.children.splice(i, 1);
                return child;
            },
            get firstChild() { return el.children[0] || null; },
        };
        return el;
    };
    const document = {
        getElementById: () => makeEl(), querySelector: () => null,
        querySelectorAll: () => [], createElement: makeEl,
        head: { appendChild() {} }, body: { appendChild() {} },
        addEventListener() {},
    };
    const window = {
        document, app: { currentLanguage: 'en' },
        LoginI18n: null, ConditionSystem: null, addEventListener() {},
        CASES: {
            trackCollaborativeContribution: (role, action, details) =>
                contributions.push({ role, action, details }),
        },
    };
    const ctx = {
        window, document,
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {},
        Date: { now: () => clock },
        Math, JSON, Array, Object, String, Number, Set, Map,
    };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/js/collaboration-ui.js')}\nthis.__ui = window.CollabUI;`, ctx);
    return {
        ui: ctx.__ui,
        contributions,
        advance: (ms) => { clock += ms; },
    };
}

const TEXT = 'The condenser coil was fouled and the pressure read low';

test('a burst of keystrokes logs ONE contribution, not one each', () => {
    // The finding: 40 characters typed inside a couple of seconds.
    const { ui, contributions, advance } = loadCollabUI();
    for (let i = 1; i <= 40; i++) {
        ui.trackTypingActivity('recorder', TEXT.slice(0, i));
        advance(50);   // fast typing — well inside the 5s window
    }
    assert.equal(contributions.length, 1,
        `one turn is one contribution, got ${contributions.length}`);
});

test('typing again after the 5s window logs a second contribution', () => {
    // The throttle must not become a one-shot latch — a team writing for ten
    // minutes should still produce turn-taking data.
    const { ui, contributions, advance } = loadCollabUI();
    ui.trackTypingActivity('recorder', 'first');
    advance(6000);
    ui.trackTypingActivity('recorder', 'first and second');
    assert.equal(contributions.length, 2, 'a new turn is a new contribution');
});

test('a turn boundary is a PAUSE, not a fixed interval', () => {
    // lastTypingTime is updated on every keystroke, so the guard fires only
    // after a >5s gap. Continuous typing is ONE turn however long it runs —
    // which is what turn-taking means here, and was already recordTurn's
    // behaviour. Pinned because "throttle to 5s" invites rewriting it as a
    // sampler that would emit a contribution every 5 seconds of typing.
    const { ui, contributions, advance } = loadCollabUI();
    for (let i = 0; i < 200; i++) {          // ~10 minutes of steady typing
        ui.trackTypingActivity('recorder', 'x'.repeat(i + 1));
        advance(3000);                        // never a 5s gap
    }
    assert.equal(contributions.length, 1, 'unbroken typing is a single turn');

    advance(6000);                            // now a real pause
    ui.trackTypingActivity('recorder', 'resumed');
    assert.equal(contributions.length, 2, 'the pause starts a new turn');
});

test('the contribution and the turn history stay in step', () => {
    // Two cadences describing "a turn" would be a reporting trap: the turn
    // history and the CASES metrics would disagree about the same typing.
    const { ui, contributions, advance } = loadCollabUI();
    // The gap is applied AFTER each call, so the trailing pause needs one
    // more keystroke to land on the far side of it.
    for (const gap of [100, 100, 6000, 100, 6000]) {
        ui.trackTypingActivity('recorder', 'typing');
        advance(gap);
    }
    ui.trackTypingActivity('recorder', 'typing');
    assert.equal(contributions.length, ui.writingTurns.length,
        'every CASES contribution corresponds to exactly one recorded turn');
    assert.equal(contributions.length, 3, 'first turn plus two after pauses');
});

test('the word count is still the real one', () => {
    // `textLength` is misnamed — app.js passes textarea.value, a STRING — so
    // the existing count is correct. Pinned because the name invites a
    // "fix" that would replace a working count with a character length.
    const { ui, contributions } = loadCollabUI();
    ui.trackTypingActivity('recorder', 'one two three four');
    assert.equal(contributions[0].details.wordCount, 4,
        'words, not characters');
});

test('the role and action still reach CASES intact', () => {
    const { ui, contributions } = loadCollabUI();
    ui.trackTypingActivity('navigator', TEXT);
    assert.equal(contributions[0].role, 'navigator');
    assert.equal(contributions[0].action, 'typing');
});

test('an absent CASES module is still tolerated', () => {
    // The call was guarded on window.CASES before; moving it must not drop
    // that guard, or the writing screen throws on every turn when the
    // framework is not loaded.
    const { ui } = loadCollabUI();
    delete ui.constructor; // no-op, keeps the shape explicit
    const src = read('ar-app/js/collaboration-ui.js');
    assert.match(src, /if \(isNewTurn && window\.CASES\)/,
        'the null guard must survive the move');
});
