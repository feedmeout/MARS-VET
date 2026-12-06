/**
 * The two AR arms were counted with different instruments.
 *
 * station_content_delivered is the event la-module calls "RESEARCH CRITICAL …
 * records what content was shown based on condition". Measured on the
 * emulator, one student per arm, arriving at one station and then tapping the
 * language toggle three times:
 *
 *                            arrival   after 3 EN/EL taps
 *   AR_SYMMETRIC  before        2              5
 *   AR_SYMMETRIC  after         1              1
 *   AR_ASYMMETRIC after         1              1
 *
 * Two independent causes.
 *
 * 1. THE REPAINT OBSERVER RAN IN AN ARM IT DOES NOT RENDER FOR.
 *    briefing-v2 overrides renderAsymmetricConditionContent and nothing else,
 *    so `.bv2-card` is a thing only the ASYMMETRIC arm produces.
 *    renderSymmetricConditionContent lives in app.js and never makes one —
 *    so the observer's `already the new card` guard could never be satisfied
 *    in the symmetric arm, and the first paint of every symmetric station
 *    triggered one extra showRoleActions(), which logs the event
 *    unconditionally on entry. __bv2Tried capped it at two rather than
 *    looping, which is why it read as stable rather than broken. The comment
 *    above that function asserted the opposite ("we never double-fire
 *    showRoleActions()'s research tracking"); it reasoned only about the
 *    asymmetric case the file was written for.
 *
 * 2. THE LANGUAGE TOGGLE WAS TREATED AS ARRIVING AT A STATION.
 *    renderCurrentLocation wraps its lifecycle block in
 *    `if (!this._retranslating)` because the fix established that an EN/EL tap is
 *    "A TRANSLATION PASS, NOT A LIFECYCLE EVENT" — but showRoleActions() is
 *    called from OUTSIDE that block. So every tap re-logged the delivery in
 *    both arms, and in the asymmetric arm also re-logged
 *    cases_exclusive_info_viewed per held role. The students are Greek; the
 *    toggle is not a rare action.
 *
 * Rewritten 3 Dec 2026 for the v3 station page: briefing-v2.js and its
 * MutationObserver are gone. js/briefing-v3.js is called by name from the
 * app's own render methods, once per render, and nothing repaints by itself,
 * so cause 1 can no longer occur. Cases 1 to 4 now pin that: no observer, no
 * poll, no patching and no call back into showRoleActions or the delivery
 * tracker from the module; the arm read at call time, never cached; an
 * unknown arm starts nothing; one renderer per arm, and only the role card
 * files cases_exclusive_info_viewed. Cases 5 to 8 pin cause 2 as before;
 * case 6 reads the exclusive-info guard in briefing-v3.js, where it now
 * lives, and runs the real card to count the events.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): a MutationObserver that
 * calls app.showRoleActions() in briefing-v3.js fails case 1; caching
 * isAsymmetric() in a module variable, or dropping the check before the
 * engine starts, fails cases 2 and 3; a trackExclusiveInfoViewed call in
 * teamBrief fails case 4; dropping `!app._retranslating` from the card's
 * guard fails case 6.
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
const APP = read('ar-app/app.js');
const BV3 = read('ar-app/js/briefing-v3.js');
const MODEL = read('ar-app/js/brief-model.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

/** role-marker, the brief model and the v3 renderer in one realm, with the given globals. */
function realm(globals = {}) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, getElementById: () => null },
        ...globals,
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    return ctx;
}

// One station with a clue for every role, as the catalogue writes them.
const LOCATION = { content: {
    roleExclusiveInfo: {
        navigator: { en: 'NAVIGATOR ONLY: The van left at 7:12 PM.' },
        narrator: { en: 'NARRATOR ONLY: Every table is booked.' },
        recorder: { en: 'RECORDER ONLY: The log says 4 °C.' },
        critic: { en: 'CRITIC ONLY: The contract lapsed in May.' },
    },
    narrativePerspectives: { navigator: { timeframe: { en: '19:00' }, keyDetail: { en: 'The valve is TES-12.' } } },
    roleInstructions: { navigator: { en: 'Say where the van is.' } },
} };

function stubApp(extra = {}) {
    return {
        currentLanguage: 'en', currentRole: 'navigator', currentLocationIndex: 0, casesEnabled: true,
        currentScenario: { id: 'test-arm-01', locations: [LOCATION] },
        _getEffectiveRoles() { return [this.currentRole]; }, _isGuestSolo: () => false,
        _rashomonOptions: () => ({ teamId: 'T1' }),
        ...extra,
    };
}

// ── 1. nothing repaints the briefing by itself ───────────────────────────

test('the station page has no repaint observer: nothing redraws the briefing behind the app', () => {
    for (const [name, src] of [['briefing-v3.js', code(BV3)], ['brief-model.js', code(MODEL)]]) {
        assert.ok(!/MutationObserver|setInterval\(|requestAnimationFrame\(/.test(src),
            name + ' must not watch the page and repaint it');
        assert.ok(!/\.prototype\.\w+\s*=[^=]/.test(src), name + ' must not patch the app');
        // The calls that file the research events stay in app.js.
        assert.ok(!/showRoleActions\s*\(|renderCurrentLocation\s*\(|trackStationContentDelivery\s*\(/.test(src),
            name + ' must not call back into the method that logs station_content_delivered');
    }
    // index.html no longer loads the module that did.
    assert.doesNotMatch(read('ar-app/index.html'), /briefing-v2\.js/);
});

test('the arm is read at call time, not captured at install time', () => {
    // ConditionSystem hydrates from storage and can be corrected later by an
    // authoritative read or a teacher reassignment. A value captured when the
    // module loaded would be the wrong one for exactly the students whose arm
    // arrived late.
    const b = code(BV3);
    assert.ok(!/var\s+\w+\s*=\s*[^;\n]*\.(isAsymmetric|getCondition)\(\)/.test(b),
        'the arm must not be cached into a variable');
    const fn = code(APP).slice(code(APP).indexOf('showRoleActions() {'));
    assert.match(fn.slice(0, 2500), /const condition = window\.ConditionSystem \? window\.ConditionSystem\.getCondition\(\) : null;/,
        'showRoleActions asks for the arm on every render');
    // Run it: the Rashomon engine starts on the render at which the arm is
    // asymmetric, whatever it was when the module loaded.
    let arm = false;
    const inits = [];
    const ctx = realm({
        ConditionSystem: { isAsymmetric: () => arm },
        RashomonNarrative: { isActive: () => false, init: (...a) => inits.push(a) },
    });
    const app = stubApp();
    ctx.MarsBriefingV3.roleCard(app, LOCATION);
    assert.equal(inits.length, 0, 'not asymmetric at this render: no engine');
    arm = true;
    ctx.MarsBriefingV3.roleCard(app, LOCATION);
    assert.equal(inits.length, 1, 'asymmetric at this render: started');
});

test('not knowing the arm starts nothing, and the card still draws', () => {
    // Being wrong that way costs a share button its revisit state; being
    // wrong the other way would start the asymmetric arm's engine for a
    // student outside it.
    for (const cs of [undefined, {}, { isAsymmetric: () => false }]) {
        const inits = [];
        const ctx = realm({
            ...(cs ? { ConditionSystem: cs } : {}),
            RashomonNarrative: { isActive: () => false, init: (...a) => inits.push(a) },
        });
        const html = ctx.MarsBriefingV3.roleCard(stubApp(), LOCATION);
        assert.equal(inits.length, 0, 'no engine for an arm nobody knows');
        assert.match(html, /^<article class="bv3-card/, 'the student still gets their card');
    }
});

test('the premise — one renderer per arm, and only the role card files exclusive-info events', () => {
    // Anchored on the two thin methods app.js keeps (tests lift them by name).
    const b = code(APP);
    const asym = b.slice(b.indexOf('renderAsymmetricConditionContent(location, roleName) {'));
    const sym = b.slice(b.indexOf('renderSymmetricConditionContent(location) {'));
    assert.match(asym.slice(0, 300), /window\.MarsBriefingV3\.roleCard\(this, location\)/);
    assert.match(sym.slice(0, 300), /window\.MarsBriefingV3\.teamBrief\(this, location\)/);
    // Run both: the card is the card, the brief the brief.
    const calls = [];
    const ctx = realm({ CASES: { trackExclusiveInfoViewed: (...a) => calls.push(a) } });
    const app = stubApp({ _hasResearchArm: () => true });
    const card = ctx.MarsBriefingV3.roleCard(app, LOCATION);
    assert.equal(calls.length, 1, 'the card: one event for the one held role');
    const brief = ctx.MarsBriefingV3.teamBrief(app, LOCATION);
    assert.equal(calls.length, 1, 'the shared brief files none: every role holds everything there');
    assert.match(card, /^<article class="bv3-card/);
    assert.doesNotMatch(card, /bv3-brief/);
    assert.match(brief, /^<section class="bv3-brief"/);
    assert.doesNotMatch(brief, /bv3-card/);
});

// ── 2. the language toggle ───────────────────────────────────────────────

test('neither delivery tracker fires on a translation pass', () => {
    const b = code(APP);
    const hits = b.match(/if \(window\.LA && window\.LA\.isActive && !this\._retranslating\) \{\s*window\.LA\.trackStationContentDelivery\(/g) || [];
    assert.equal(hits.length, 2, 'both the symmetric and the asymmetric branch');
    assert.ok(!/if \(window\.LA && window\.LA\.isActive\) \{\s*window\.LA\.trackStationContentDelivery\(/.test(b),
        'no unguarded call is left');
});

test('nor does the exclusive-info tracker', () => {
    const b = code(BV3);
    assert.match(b, /if \(window\.CASES && app\.casesEnabled && !app\._retranslating\) \{/);
    assert.ok(!/if \(window\.CASES && app\.casesEnabled\) \{/.test(b),
        'the unguarded form must be gone');
    // Run it: an arrival files one per held role, the repaint none.
    const calls = [];
    const ctx = realm({ CASES: { trackExclusiveInfoViewed: (...a) => calls.push(a) } });
    const app = stubApp({ _getEffectiveRoles: () => ['recorder', 'critic'] });
    ctx.MarsBriefingV3.roleCard(app, LOCATION);
    assert.deepEqual(calls.map((c) => c[0]), ['recorder', 'critic']);
    app._retranslating = true;
    ctx.MarsBriefingV3.roleCard(app, LOCATION);
    assert.equal(calls.length, 2, 'the EN/EL repaint files nothing');
});

test('the premise — _retranslating really does mark a language repaint', () => {
    // Pinned because both fixes above are worthless if the flag stops
    // meaning what the fix made it mean, and nothing else in either file says so.
    const b = code(APP);
    assert.match(b, /this\._retranslating = true;/);
    assert.match(b, /this\._retranslating = false;/);
    assert.match(b, /if \(!this\._retranslating\) \{/,
        'renderCurrentLocation still gates its own lifecycle block on it');
});

test('the rendering itself is NOT suppressed — only the logging', () => {
    // A language tap must still repaint the copy; that is the entire point of
    // the tap. Only the research events are suppressed.
    const b = code(APP);
    const at = b.indexOf('showRoleActions() {');
    assert.notEqual(at, -1);
    const fn = b.slice(at, at + 4000);
    assert.ok(!/^\s*if \(this\._retranslating\) return;/m.test(fn),
        'showRoleActions must still run and redraw the card');
    assert.ok(!/^\s*if \(app\._retranslating\) return/m.test(code(BV3)),
        'and the card module must still draw it');
});
