/**
 * A suggestion closes the Decide card.
 *
 * At a decision everyone but the Recorder suggests an option, and the
 * Recorder sends the team's answer. A tap on an option left the card up with
 * nothing more to do on it, and the header's Back was the only way out; the
 * answer then came in under the closed card and nothing on the page said so:
 * the Decide button carried the same dot before and after. In the owner's
 * test of 12 December 2026 the visitor suggested A, the Narrator had B and
 * the Critic C, and the visitor could not tell what the Recorder had sent.
 *
 *   - suggestOption() says what was suggested and who sends
 *     (decision-suggested), and the AR page closes the card on it;
 *   - a chip over the station's name says "You suggested A to the Recorder",
 *     and "The Recorder sent the team's answer: A" when the answer comes in
 *     with the card closed; the Decide button then reads "See answer" until
 *     the card is opened again;
 *   - a student the Recorder's seat passes to while the card is closed is
 *     told that they send, since the team waits for them;
 *   - the sender's card is not closed by a tap: it asks to confirm.
 *
 * The page's own listeners and the real engine run here, in a realm with a
 * stand-in for the few elements they touch.
 *
 * Fails against the unmodified tree: 6 of 6.
 *
 * Run via:  cd tests && node --test unit/decision-card-closes-on-tap.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readSource(resolve(here, '..', '..', rel), 'utf8');
const DS = read('ar-app/js/decision-system.js');
const SV = read('ar-app/scene-viewer.html');

function between(start, end) {
    const a = SV.indexOf(start);
    assert.notEqual(a, -1, 'found ' + start);
    const b = SV.indexOf(end, a);
    assert.notEqual(b, -1, 'found ' + end);
    return SV.slice(a, b + end.length);
}

function node(id) {
    const cls = new Set();
    const n = {
        id, style: {}, attrs: {}, children: [], _text: '', onclick: null, dataset: {},
        classList: {
            add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)),
            contains: (c) => cls.has(c), toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); },
        },
        set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
        get className() { return [...cls].join(' '); },
        setAttribute(k, v) { n.attrs[k] = String(v); },
        removeAttribute(k) { delete n.attrs[k]; },
        appendChild(c) { n.children.push(c); return c; },
        closest: () => n.button || null,
        querySelectorAll: () => [],
        get textContent() { return n._text + n.children.map((c) => c.textContent).join(''); },
        set textContent(v) { n._text = String(v); n.children = []; },
    };
    return n;
}

const OPTIONS = ['a', 'b', 'c'].map((id) => ({ id, text: { en: id }, npcResponse: { en: 'ok' }, points: 5, isOptimal: id === 'a' }));

/** The AR page's Decide part with the real engine: a team's decision is open. */
function page({ role = 'navigator', lang = 'en' } = {}) {
    const els = {};
    ['ar-head-mid', 'decision-container', 'lbl-decide', 'decide-btn', 'decide-state'].forEach((id) => { els[id] = node(id); });
    els['lbl-decide'].button = els['decide-btn'];
    const on = { window: {}, document: {} };
    const listen = (where) => (type, fn) => { (on[where][type] = on[where][type] || []).push(fn); };
    const fire = (where) => (e) => { (on[where][e.type] || []).forEach((fn) => fn(e)); return true; };
    const ctx = {
        console: { log() {}, warn() {}, error() {}, debug() {} },
        currentLang: lang,
        // The page's station state, which the Decide button reads
        // (laterStationOf): one station, and a decision that names none.
        currentScenario: null, locations: [], currentLocation: 0,
        Math, JSON, Date, Object, Array, String, Number, Boolean, RegExp, Map, Set, isFinite, parseInt,
        setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
        addEventListener: listen('window'),
        dispatchEvent: fire('window'),
        document: {
            getElementById: (id) => els[id] || (els['ar-head-mid'].children.find((c) => c.id === id)) || null,
            createElement: () => node(''),
            addEventListener: listen('document'),
            dispatchEvent: fire('document'),
        },
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(DS, ctx);
    vm.runInContext([
        between('var UI_STRINGS = {', '\n        };'),
        between('function t(key) {', '\n        }'),
        between('var shareChipTimer = null;', 'return true;\n        }'),
        between('function decisionLeftOpen() {', '\n        }'),
        between('/** Back to the scene: the decision stays open', 'updateDecideButtonState();\n        };'),
        between('/** Has the Recorder\'s seat passed', "window.addEventListener('decision-complete', updateDecideButtonState);"),
        between("window.addEventListener('decision-suggested'", '\n        });'),
        between("window.addEventListener('decision-made'", '\n        });'),
        between("document.addEventListener('recorder-seat-changed', function () {\n            var ds", '\n        });'),
    ].join('\n'), ctx);
    const ds = ctx.decisionSystem;
    ds.decisionPoints = { dp1: { id: 'dp1', question: { en: 'q' }, options: OPTIONS } };
    ds.setLanguage(lang);
    ds.setRole(role);
    ds.teamId = 'T1';
    ds.container = els['decision-container'];
    ds.triggerDecision('dp1');
    assert.ok(els['decision-container'].classList.contains('active'), 'the card is open');
    const open = () => els['decision-container'].classList.contains('active');
    const chip = () => {
        const c = els['ar-head-mid'].children[0];
        return c && c.classList.contains('show') ? c.textContent : '';
    };
    const seat = (holder) => {
        ctx.MARSVET_RecorderSeat = { state: () => ({ holder, reason: 'seated' }) };
        ctx.document.dispatchEvent(new ctx.CustomEvent('recorder-seat-changed', { detail: { holder } }));
    };
    const answer = (optionId, by) => ds._applyRemoteAnswer({ decisionId: 'dp1', optionId, submittedByRole: by });
    return { ds, els, open, chip, seat, answer, label: () => els['lbl-decide'].textContent, said: () => els['decide-state'].textContent };
}

test('a change of suggestion after Confirm cannot turn a split into unanimity', async () => {
    const { ds } = page({ role: 'recorder' });
    let receive;
    ds.teamSize = 2;
    ds._renderSuggestionSummary = () => {};
    ds._getDb = () => ({ collection: () => ({ doc: () => ({ onSnapshot(fn) { receive = fn; } }) }) });
    ds._subscribeTeamDecision('dp1');
    const suggest = navigator => receive({ exists: true, data: () => ({ decisionId: 'dp1', suggestions: { navigator } }) });
    suggest('a');
    ds.optionsElement = node('options');
    ds._styledConfirm = async () => true;
    ds._claimOfficialAnswer = async () => {
        suggest('b');
        return { written: true };
    };
    await ds.selectOption(OPTIONS[1], node('chosen'));
    const verdict = ds.decisionHistory[0];
    assert.equal(verdict.selectedOption, 'b');
    assert.equal(verdict.votingPattern.navigator, 'a');
    assert.equal(verdict.consensusReached, false);
    assert.equal(verdict.isUnanimous, false);
});

test('Continue takes the focus from the locked answer, never from something in use', () => {
    const { ds, els } = page();
    const next = els['decision-continue-btn'] = Object.assign(node('decision-continue-btn'), { offsetWidth: 100 });
    let focused = 0;
    next.focus = () => { focused++; };
    ds._bringIntoView = () => {};
    const document = ds.constructor.constructor('return document')();
    for (const [at, moved] of [[document.body = node('body'), 1], [{ disabled: true }, 2], [{ disabled: false }, 2]]) {
        document.activeElement = at;
        ds._revealContinue();
        assert.equal(focused, moved);
    }
});

test('an answer stopped because a teammate answers now says that it was not sent', async () => {
    for (const [lang, said] of [['en', /not sent/], ['el', /δεν στάλθηκε/]]) {
        const { ds, els, seat } = page({ role: 'recorder', lang });
        const box = node('box');
        els['decision-gate-styles'] = node('');
        ds._discussHold = false;
        box.insertBefore = (note) => { els[note.id] = note; note.children.forEach((c) => { if (c.id) els[c.id] = c; }); note.remove = () => { delete els[note.id]; }; };
        ds.optionsElement = Object.assign(node('options'), { parentNode: box });
        ds._styledConfirm = async () => true;
        ds._claimOfficialAnswer = async () => { seat('critic'); return { stopped: 'seat' }; };
        await ds.selectOption(OPTIONS[1], node('chosen'));
        assert.equal(ds.answerSelected, false);
        assert.match(els['decision-gate-note'].textContent, said);
        assert.match(els['decision-gate-note'].textContent, lang === 'en' ? /Critic/ : /Κριτικ/, 'and who sends it');
    }
});

test('a suggestion closes the card, says what was suggested and to whom, and leaves the decision open', () => {
    const p = page();
    p.ds.suggestOption(OPTIONS[0], null);
    assert.equal(p.open(), false, 'the tap closes the card');
    assert.equal(p.chip(), 'You suggested A to the Recorder');
    assert.equal(p.ds.currentDecision.id, 'dp1', 'the decision is not over');
    assert.equal(p.ds.answerSelected, false, 'a suggestion is not the team\'s answer');
    assert.equal(p.ds.currentVotes.navigator, 'a', 'it is still the member\'s vote');
    assert.equal(p.label(), 'Decide');
    assert.ok(p.els['decide-btn'].classList.contains('is-pending'), 'the dot marks the way back');

    // Reopened by hand, another tap changes it and closes the card again.
    p.ds.reopen();
    assert.equal(p.open(), true);
    p.ds.suggestOption(OPTIONS[2], null);
    assert.equal(p.open(), false);
    assert.equal(p.chip(), 'You suggested C to the Recorder');
    assert.equal(p.ds._suggestionSelection, 'c');
});

test('the answer that comes in with the card closed is said, and the Decide button asks for the look', () => {
    const p = page();
    p.ds.suggestOption(OPTIONS[0], null);
    p.answer('b', 'recorder');
    assert.equal(p.open(), false, 'nothing opens by itself');
    assert.equal(p.chip(), "The Recorder sent the team's answer: B", 'the answer sent, not the student\'s own suggestion');
    assert.equal(p.label(), 'See answer');
    assert.equal(p.said(), "The team's answer is in");

    // With the card open the answer shows there, and no chip repeats it.
    const q = page();
    q.answer('b', 'recorder');
    assert.equal(q.open(), true);
    assert.equal(q.chip(), '');
});

test('a student the seat passes to while the card is closed is told that they send', () => {
    const p = page({ role: 'critic' });
    p.ds.suggestOption(OPTIONS[1], null);
    p.seat('critic');
    assert.equal(p.chip(), "You send the team's answer");
    assert.equal(p.label(), 'Send answer');
    assert.equal(p.said(), "You send the team's answer");

    // Everyone else suggests to whoever holds it, and hears who sent.
    const q = page({ role: 'navigator' });
    q.seat('critic');
    q.ds.suggestOption(OPTIONS[1], null);
    assert.equal(q.chip(), 'You suggested B to the Critic');
    assert.equal(q.label(), 'Decide');
    q.answer('a', 'critic');
    assert.equal(q.chip(), "The Critic sent the team's answer: A");
});

test('in Greek, in one language', () => {
    const p = page({ lang: 'el' });
    p.ds.suggestOption(OPTIONS[0], null);
    assert.equal(p.chip(), 'Πρότεινες το A στον Καταγραφέα');
    p.answer('a', 'recorder');
    assert.equal(p.chip(), 'Ο Καταγραφέας έστειλε την απάντηση της ομάδας: A');
    // Not «Απάντηση» alone, which can be read as "give an answer".
    assert.equal(p.label(), 'Δες την απάντηση');
    const h = page({ role: 'critic', lang: 'el' });
    h.ds.suggestOption(OPTIONS[0], null);
    h.seat('critic');
    assert.equal(h.chip(), 'Στέλνεις εσύ την απάντηση της ομάδας');
    assert.equal(h.label(), 'Αποστολή');
});

test('closing the card keeps the discussion window running', () => {
    const p = page();
    const clock = p.ds.discussionTimer;
    assert.ok(clock, 'the window runs');
    p.ds.suggestOption(OPTIONS[0], null);
    assert.equal(p.ds.discussionTimer, clock, 'the tap does not stop it');
});

test('the sender\'s tap does not close the card: only a suggestion does', () => {
    const at = DS.indexOf('async selectOption(option, buttonElement) {');
    const select = DS.slice(at, DS.indexOf('_styledConfirm(answerText, chosen) {'));
    assert.doesNotMatch(select, /decision-suggested/);
    assert.equal(DS.split("new CustomEvent('decision-suggested'").length - 1, 1, 'said in one place');
    const said = SV.slice(SV.indexOf("window.addEventListener('decision-made'"));
    assert.doesNotMatch(said.slice(0, said.indexOf('\n        });')), /minimizeDecision|\.hide\(\)|classList\.remove/,
        'the answer never closes a card that is being read');
});
