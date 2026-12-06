/**
 * Three navigations that went somewhere else.
 *
 * ── A CTA that passed a parameter nobody read ─────────────────────────
 *
 * The completed-scenario card offers "Review submissions" and links to
 * `student-progress.html?scenario=<id>`. That page reads `tab` and `focus`,
 * and has never read `scenario`. So the student pressed a button promising
 * their submissions and landed on the DEFAULT tab (Growth), which shows none
 * of them — the parameter carrying the whole intent was dropped on the floor.
 *
 * `?scenario=` now selects the Journey tab, where the per-scenario chapters
 * live, and scrolls to the chapter it names.
 *
 * ── A GATE that pushed a history entry ────────────────────────────────
 *
 * hub.html's auth gate bounced with `location.href`, which PUSHES. A teacher
 * sent to the login page pressed Back, landed on hub.html, was bounced again,
 * pressed Back… each press adding another entry to the stack it was trying to
 * escape. On a phone Back is the system gesture, so the trap is the default
 * way out of the page.
 *
 * `location.replace()` overwrites the entry instead. The distinction is
 * href-for-navigations, replace-for-gates — and the dashboard link is a real
 * navigation, so it is deliberately left alone.
 *
 * ── A Back that walked into a survey ──────────────────────────────────
 *
 * The progress page's Back was `if (history.length > 1) history.back()`.
 * research-questionnaire.html's done-card links to the progress page, so Back
 * dropped a student straight back into a questionnaire they had just submitted.
 * On a signed-in device they meet the wave lock; on a kiosk, where nothing
 * locks, they meet a live form inviting a second response under the same wave.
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

const APP = read('ar-app/app.js');
const PROGRESS = read('ar-app/student-progress.html');
const HUB = read('ar-app/hub.html');

// ---------------------------------------------------------------------------
// The parameter now means something.
// ---------------------------------------------------------------------------

/** The real initial-tab decision, lifted. */
function initialTab({ tab = null, scenario = null, focus = null, paperArm = false } = {}) {
    const at = PROGRESS.indexOf("let initial = params.get('tab');");
    assert.notEqual(at, -1, 'the tab resolver moved');
    const end = PROGRESS.indexOf('window.showProgressTab(initial);', at);
    const src = PROGRESS.slice(at, end);
    return new Function('params', 'VALID', 'paperArm', src + '\nreturn initial;')(
        { get: (k) => ({ tab, scenario, focus }[k]) },
        ['growth', 'journey', 'standings', 'feedback', 'research'],
        paperArm);
}

test('?scenario= opens the Journey tab', () => {
    // The finding. ?scenario= used to fall through to 'growth', which shows no
    // submissions at all.
    assert.equal(initialTab({ scenario: 'hvac-refrigeration-01' }), 'journey');
});

test('an explicit ?tab= still wins over it', () => {
    // The caller who says exactly what they want must not be second-guessed.
    assert.equal(initialTab({ tab: 'standings', scenario: 'hvac-01' }), 'standings');
});

test('the other entry points are unchanged', () => {
    assert.equal(initialTab({ focus: 'leaderboard' }), 'standings');
    assert.equal(initialTab({}), 'growth');
    assert.equal(initialTab({ paperArm: true }), 'research');
});

test('a paper student is never sent to a tab they cannot see', () => {
    // Growth/Journey/Feedback are hidden for the paper arm. A ?scenario= link
    // reaching one of them would land on a blank panel.
    const at = PROGRESS.indexOf("if (paperArm && ['growth', 'journey', 'feedback'].indexOf(initial) !== -1)");
    assert.notEqual(at, -1, 'the paper-arm correction is gone');
    // And it must run AFTER the scenario branch, or the correction is bypassed.
    assert.ok(PROGRESS.indexOf("params.get('scenario') ? 'journey'") < at,
        'the paper-arm guard must be able to override the scenario branch');
});

test('the chapter carries the id the link names', () => {
    // Without the data-scenario id the scroll has nothing to find.
    assert.match(PROGRESS, /<div class="chapter-item \$\{status\}" data-scenario="/);
});

test('the CTA still sends the id it always sent', () => {
    // The fix is on the receiving side; the link itself was never wrong.
    assert.match(APP, /student-progress\.html\?scenario=' \+ encodeURIComponent\(scenario\.id\)/);
});

test('a scenario with no chapter gives up quietly', () => {
    // A stale or mistyped link must not leave a timer running forever, and
    // must not error — the Journey tab is still the right place to be.
    const at = PROGRESS.indexOf("const wanted = params.get('scenario');");
    assert.notEqual(at, -1, 'the scroll-to-chapter block is missing');
    // Window widened for an earlier fix's auto-expand of the reports toggle inside the
    // same seek block; the bound itself is unchanged.
    const body = PROGRESS.slice(at, at + 1500);
    assert.match(body, /clearInterval\(seek\)/);
    assert.match(body, /\+\+tries > \d+/, 'the poll must be bounded');
});

// ---------------------------------------------------------------------------
// A gate replaces, a navigation pushes.
// ---------------------------------------------------------------------------

test('neither auth gate pushes a history entry any more', () => {
    // The finding. Both gates fire on page load, so href made Back a loop.
    const gates = HUB.match(/window\.location\.(href|replace)\s*[=(]\s*'?teacher-login\.html'?\)?/g) || [];
    assert.ok(gates.length >= 3, 'expected the three teacher-login redirects');
    for (const g of gates) {
        assert.ok(/replace\(/.test(g), 'a teacher-login redirect still pushes: ' + g);
    }
});

test('sign-out replaces too', () => {
    // A hub that reappears on Back after "sign out" reads like the sign-out
    // failed — and the gate would only bounce them straight out again.
    const at = HUB.indexOf('await firebase.auth().signOut();');
    assert.notEqual(at, -1);
    // NOT a fixed byte window. The slice was `HUB.slice(at, at + 400)`, and adding
    // a comment above the navigation pushed it past 400 characters — a correct
    // sign-out failing on prose. Assert instead that the FIRST navigation
    // after signOut() is the replace, which is the actual guarantee and cannot
    // be broken by anything written near it.
    const after = HUB.slice(at);
    const nav = after.search(/window\.location\.(replace|href|assign)\(/);
    assert.notEqual(nav, -1, 'sign-out must navigate somewhere');
    assert.match(after.slice(nav, after.indexOf(')', nav) + 1),
        /window\.location\.replace\('teacher-login\.html'\)/,
        'the first navigation after sign-out must REPLACE, not push');
});

test('the dashboard link is deliberately NOT replaced', () => {
    // Not every location.href is a bounce. Opening the orchestration
    // dashboard is a real navigation, and Back should return to the hub.
    assert.match(HUB, /window\.location\.href = 'teacher-dashboard\/index\.html'/,
        'the dashboard link must stay a normal push');
});

// ---------------------------------------------------------------------------
// Back never returns into a questionnaire.
// ---------------------------------------------------------------------------

/** The real Back handler, lifted, over a controllable history/referrer. */
function backHandler({ length = 3, referrer = '' } = {}) {
    const at = PROGRESS.indexOf('function marsvetProgressBack() {');
    assert.notEqual(at, -1, 'the Back handler is missing');
    const end = PROGRESS.indexOf('\n    }', at);
    const calls = [];
    const fn = new Function('history', 'document', 'calls',
        PROGRESS.slice(at, end + 6) + '\nreturn marsvetProgressBack;')(
        { length, back: () => calls.push('back') },
        { referrer },
        calls);
    return { result: fn(), calls };
}

test('Back from a questionnaire follows the href instead', () => {
    // The finding. history.back() here re-opened a submitted survey.
    const r = backHandler({ referrer: 'https://ar-vet.web.app/research-questionnaire.html?t=2' });
    assert.equal(r.result, true, 'true lets the <a href> navigate');
    assert.deepEqual(r.calls, [], 'history.back() must not run');
});

test('the paper kiosk survey is refused too', () => {
    // The kiosk has no wave lock at all, so a second response is a live risk.
    const r = backHandler({ referrer: 'https://ar-vet.web.app/paper-survey.html' });
    assert.equal(r.result, true);
    assert.deepEqual(r.calls, []);
});

test('an ordinary referrer still goes back', () => {
    // The affordance exists because students were stranded here. It must keep
    // working for every normal entry point.
    const r = backHandler({ referrer: 'https://ar-vet.web.app/index.html' });
    assert.equal(r.result, false, 'false suppresses the href');
    assert.deepEqual(r.calls, ['back']);
});

test('a cold open uses the href', () => {
    assert.equal(backHandler({ length: 1, referrer: '' }).result, true);
});

test('an EMPTY referrer with history present still uses the href', () => {
    // A browser that withholds the referrer tells us nothing about where
    // back() would land, and the href is the safe answer.
    const r = backHandler({ length: 5, referrer: '' });
    assert.equal(r.result, true);
    assert.deepEqual(r.calls, []);
});

test('the handler never throws', () => {
    // It runs from an inline onclick; an exception there would leave the
    // control dead and the student stranded, which is the bug it replaced.
    const at = PROGRESS.indexOf('function marsvetProgressBack() {');
    const body = PROGRESS.slice(at, PROGRESS.indexOf('\n    }', at));
    assert.match(body, /catch \(e\) \{[\s\S]*return true;/, 'a throw must fall back to the href');
});

test('the control still has a real href to fall back to', () => {
    // Every "return true" above depends on it.
    assert.match(PROGRESS, /<a href="index\.html" class="header-back"[^>]*onclick="return marsvetProgressBack\(\);"/);
});
