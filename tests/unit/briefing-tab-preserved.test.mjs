/**
 * Toggling the language keeps the open word and the opened piece.
 *
 * The card has no tabs: clue, key detail and job are all in view. What a student
 * can still open on the station page is a word's meaning (a word chip) and, in the
 * open demo, a told teammate's piece (a tile of the team block). setLanguage()
 * re-runs renderCurrentLocation() when a scenario is active, which goes through
 * showRoleActions() and rebuilds the page from scratch, so without care the EN/EL
 * toggle would close either of them. js/briefing-v3.js holds the open word per
 * station (words(), reset on a new station) and reads the open piece off the
 * page before it redraws the team block (renderStrip).
 *
 * The tests run the real module against a small DOM built from the HTML it draws:
 * the open word and the open piece survive the repaint, in the new language; a new
 * station opens nothing; opening one closes the other of its kind (one
 * implementation, shared by the tap and the repaint); a repaint with nothing
 * open opens nothing; and an open piece whose tile is gone is not forced. The
 * restore is by NAME (a data attribute), not by matching an onclick string. The
 * app.js wiring is pinned: the repaint is synchronous and marked as a translation
 * pass.
 *
 * Mutations that must fail: the word memory reset on every call fails cases 1
 * and 6; never reset fails cases 2 and 6; the open piece read after the redraw
 * fails cases 3, 4 and 6; a toggle that leaves the other piece open fails case 4;
 * the repaint run without _retranslating fails case 7.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();
const BV3 = read('ar-app/js/briefing-v3.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ---------------------------------------------------------------------------
// A DOM just large enough for the page's two disclosures: the elements are
// parsed out of the HTML the module draws, so the module's own markup is
// what the selectors run against.
// ---------------------------------------------------------------------------

const decode = (s) => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function element(attrs, inner, owner) {
    const e = {
        attrs, owner,
        getAttribute: (k) => (k in attrs ? decode(attrs[k]) : null),   // as a browser reads it
        setAttribute: (k, v) => { attrs[k] = String(v); },
        get hidden() { return 'hidden' in attrs; },
        set hidden(v) { if (v) attrs.hidden = ''; else delete attrs.hidden; },
        _inner: inner,
        get innerHTML() { return e._inner; },
        set innerHTML(v) { e._inner = v; },
        querySelector: (sel) => (sel === '.vocab-term'
            ? { textContent: decode((inner.match(/<span class="vocab-term">([^<]*)<\/span>/) || ['', ''])[1]) } : null),
        closest: (sel) => (matches(e, sel) ? e : owner.closest(sel)),
    };
    return e;
}
function matches(e, sel) {
    const m = sel.match(/^([.#])([\w-]+)((?:\[[\w-]+="[^"]*"\])*)$/);
    if (!m) return false;
    let ok = m[1] === '#' ? e.attrs.id === m[2] : String(e.attrs.class || '').split(/\s+/).includes(m[2]);
    for (const a of m[3].matchAll(/\[([\w-]+)="([^"]*)"\]/g)) ok = ok && e.attrs[a[1]] === a[2];
    return ok;
}
/** A container whose innerHTML is parsed into the buttons and divs it holds. */
function container(name, closestNames = []) {
    let html = '';
    let els = [];
    const c = {
        get innerHTML() { return html; },
        set innerHTML(v) {
            html = v;
            els = [...v.matchAll(/<(button|div|section|p)\b([^>]*)>/g)].map((m) => {
                const attrs = {};
                for (const a of m[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attrs[a[1]] = a[2] === undefined ? '' : a[2];
                const rest = v.slice(m.index + m[0].length);
                const end = rest.indexOf('</' + m[1] + '>');
                return element(attrs, end === -1 ? '' : rest.slice(0, end), c);
            });
        },
        all: () => els,
        querySelector: (sel) => els.find((e) => matches(e, sel)) || null,
        querySelectorAll: (sel) => els.filter((e) => matches(e, sel)),
        closest: (sel) => (closestNames.includes(sel) ? c : null),
        hidden: false,
    };
    return c;
}

/** The module on a page holding the words box and the team block's host. */
function page() {
    const vocab = container('vocab', ['#vocab-content']);
    const body = container('body', ['.bv3-strip-body']);
    const live = { textContent: '' };
    let built = false;
    const host = {
        hidden: true,
        set innerHTML(v) { built = /bv3-strip-body/.test(v); },
        get innerHTML() { return built ? body.innerHTML : ''; },
        querySelector: (sel) => (!built ? null
            : sel === '.bv3-strip-body' ? body : sel === '.bv3-strip-live' ? live : body.querySelector(sel)),
    };
    const listeners = {};
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Date,
        document: {
            addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
            getElementById: (id) => {
                if (id === 'rashomon-timeline-panel') return host;
                if (id === 'vocab-content') return vocab;
                return vocab.querySelector('#' + id) || body.querySelector('#' + id);
            },
        },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    const V = ctx.MarsBriefingV3;
    return {
        V, ctx, vocab, body,
        /** renderCurrentLocation's line for the words. */
        drawWords: (app, list) => { vocab.innerHTML = V.words(app, list); },
        /** A tap on a chip, through the module's own click listener. */
        tapWord: (idx) => {
            const chip = vocab.querySelector('.bv3-chip[data-vocab-idx="' + idx + '"]');
            assert.ok(chip, 'chip ' + idx + ' is drawn');
            for (const f of listeners.click || []) f({ target: { closest: (sel) => (sel === '.bv3-chip' ? chip : null) } });
        },
        openWord: () => vocab.querySelectorAll('.bv3-chip[aria-expanded="true"]').map((c) => c.getAttribute('data-vocab-idx')),
        defText: () => decode((vocab.querySelector('#bv3-word-def') || { innerHTML: '' }).innerHTML.replace(/<[^>]+>/g, ' ')).trim(),
        openPieces: () => body.querySelectorAll('.bv3-tile-btn[aria-expanded="true"]').map((b) => b.getAttribute('aria-controls')),
        shownPanels: () => body.querySelectorAll('.bv3-strip-piece').filter((p) => !p.hidden).map((p) => p.attrs.id),
        tile: (role) => body.querySelector('.bv3-tile-btn[aria-controls="bv3-piece-' + role + '"]'),
    };
}

const VOCAB = [
    { term: 'superheat', definition: { en: 'Heat above boiling point.', el: 'Θερμότητα πάνω από το σημείο βρασμού.' } },
    { term: 'hunting', definition: { en: 'A valve that keeps swinging.', el: 'Βαλβίδα που ταλαντεύεται.' } },
    { term: 'evaporator', definition: { en: 'Where the refrigerant boils.', el: 'Εκεί που βράζει το ψυκτικό.' } },
];
const LOCATION = { content: { roleExclusiveInfo: {
    navigator: { en: 'NAVIGATOR ONLY: The van left at 7:12 PM.', el: 'ΜΟΝΟ ΠΛΟΗΓΟΣ: Το βαν έφυγε στις 7:12 μ.μ.' },
    narrator: { en: 'NARRATOR ONLY: Every table is booked.', el: 'ΜΟΝΟ ΑΦΗΓΗΤΗΣ: Όλα τα τραπέζια είναι κλεισμένα.' },
    recorder: { en: 'RECORDER ONLY: The log says 4 °C.', el: 'ΜΟΝΟ ΚΑΤΑΓΡΑΦΕΑΣ: Το ημερολόγιο γράφει 4 °C.' },
    critic: { en: 'CRITIC ONLY: The contract lapsed in May.', el: 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: Το συμβόλαιο έληξε τον Μάιο.' },
} } };
const appAt = (loc = 0) => ({
    currentLanguage: 'en', currentRole: 'navigator', currentLocationIndex: loc,
    currentScenario: { id: 'toggle-01' }, _getEffectiveRoles: () => ['navigator'], _isGuestSolo: () => false,
});
// The open demo, two teammates told (renderTimelineAssembly's argument).
const TOLD = { order: ['navigator', 'narrator', 'recorder', 'critic'], shared: ['narrator', 'critic'], covered: [], mine: ['navigator'], demo: true };

// ---------------------------------------------------------------------------
// Behaviour.
// ---------------------------------------------------------------------------

test('an open word stays open through the EN/EL repaint, its meaning in the new language', () => {
    const p = page();
    const app = appAt();
    p.drawWords(app, VOCAB);
    assert.deepEqual(p.openWord(), [], 'nothing open on arrival');
    p.tapWord(1);
    assert.deepEqual(p.openWord(), ['1']);
    assert.match(p.defText(), /hunting\s+A valve that keeps swinging\./);
    // The toggle: renderCurrentLocation draws the words again, from scratch.
    app.currentLanguage = 'el';
    p.drawWords(app, VOCAB);
    assert.deepEqual(p.openWord(), ['1'], 'the open word survives the rebuild');
    assert.match(p.defText(), /hunting\s+Βαλβίδα που ταλαντεύεται\./, 'its meaning in Greek');
});

test("a teacher's own story: a tap shows the word's example under its meaning, and only where one was written", () => {
    const p = page();
    // As storyToScenario publishes it: plain strings, and no answer key.
    const app = p.ctx.app = { ...appAt(), currentScenario: { id: 'story_1', ownerUid: 'teacher', locations: [
        { writingTask: null }, { writingTask: { scaffolding: { high: { template: 'Room: ___', hints: [] }, low: { hints: [] } } } }] } };
    const own = [
        { term: 'invoice', definition: 'A list of what a guest pays.', example: 'Print the <b>invoice</b> & sign "here".' },
        { term: 'lobby', definition: 'The entrance hall.', example: '' },
        { term: 'key card', definition: 'It opens the room.', example: '   ' },
        { term: 'porter', definition: 'A person who carries bags.' },
    ];
    p.drawWords(app, own);
    p.tapWord(0);
    assert.equal(p.defText().replace(/\s+/g, ' '), 'invoice A list of what a guest pays. Example: Print the <b>invoice</b> & sign "here".');
    const html = p.vocab.querySelector('#bv3-word-def').innerHTML;
    assert.match(html, /&lt;b&gt;invoice&lt;\/b&gt; &amp; sign &quot;here&quot;/, 'escaped once, like the meaning');
    app.currentLanguage = 'el';
    p.drawWords(app, own);
    assert.match(p.defText(), /Παράδειγμα:\s+Print the/, 'drawn again in Greek');
    p.tapWord(0);
    p.tapWord(0);
    assert.match(p.defText(), /Παράδειγμα:\s+Print the/, 'and opened by a tap in Greek');
    for (const i of [1, 2, 3]) {
        p.tapWord(i);
        assert.ok(p.defText().startsWith(own[i].term));
        assert.doesNotMatch(p.defText(), /Παράδειγμα|undefined/, own[i].term + ' has no example');
    }
});

test('a new station opens nothing, and a list that shrank does not keep a stale word', () => {
    const p = page();
    const app = appAt(0);
    p.drawWords(app, VOCAB);
    p.tapWord(2);
    app.currentLocationIndex = 1;
    p.drawWords(app, VOCAB);
    assert.deepEqual(p.openWord(), [], 'the next station starts closed');
    assert.equal(p.defText(), '');
    // Back at a station whose list is now shorter than the open index.
    app.currentLocationIndex = 0;
    p.drawWords(app, VOCAB);
    p.tapWord(2);
    p.drawWords(app, VOCAB.slice(0, 2));
    assert.deepEqual(p.openWord(), [], 'an index past the list is dropped, not forced');
});

test('an opened teammate piece stays open through the repaint, in the new language', () => {
    const p = page();
    const app = appAt();
    p.V.renderStrip(app, LOCATION, TOLD);
    assert.deepEqual(p.openPieces(), [], 'nothing open on arrival');
    p.V.togglePiece(p.tile('narrator'));
    assert.deepEqual(p.openPieces(), ['bv3-piece-narrator']);
    assert.deepEqual(p.shownPanels(), ['bv3-piece-narrator']);
    // The toggle: showRoleActions → renderTimelineAssembly draws the block again.
    app.currentLanguage = 'el';
    p.V.renderStrip(app, LOCATION, TOLD);
    assert.deepEqual(p.openPieces(), ['bv3-piece-narrator'], 'the open piece survives the rebuild');
    assert.deepEqual(p.shownPanels(), ['bv3-piece-narrator'], 'and its text is shown, not just its button');
    assert.match(p.body.innerHTML, /Όλα τα τραπέζια είναι κλεισμένα\./, 'in Greek');
});

test('one implementation: opening one closes the other, on a tap and after a repaint alike', () => {
    const p = page();
    const app = appAt();
    p.V.renderStrip(app, LOCATION, TOLD);
    p.V.togglePiece(p.tile('narrator'));
    p.V.togglePiece(p.tile('critic'));
    assert.deepEqual(p.openPieces(), ['bv3-piece-critic'], 'one piece open at a time');
    assert.deepEqual(p.shownPanels(), ['bv3-piece-critic']);
    const before = { open: p.openPieces(), shown: p.shownPanels() };
    p.V.renderStrip(app, LOCATION, TOLD);
    assert.deepEqual({ open: p.openPieces(), shown: p.shownPanels() }, before, 'the repaint leaves the state the tap left');
    p.V.togglePiece(p.tile('critic'));
    assert.deepEqual(p.openPieces(), [], 'a second tap closes it');
    // The words, the same: one meaning at a time.
    p.drawWords(app, VOCAB);
    p.tapWord(0);
    p.tapWord(2);
    assert.deepEqual(p.openWord(), ['2']);
    p.tapWord(2);
    assert.deepEqual(p.openWord(), [], 'a second tap closes the meaning');
});

test('a repaint with nothing open opens nothing, and a piece whose tile is gone is not forced', () => {
    const p = page();
    const app = appAt();
    p.V.renderStrip(app, LOCATION, TOLD);
    p.V.renderStrip(app, LOCATION, TOLD);
    assert.deepEqual(p.openPieces(), []);
    p.V.togglePiece(p.tile('narrator'));
    // The Narrator's tile is no longer a told teammate's piece (a class, not
    // the demo): nothing to reopen, and no error.
    assert.doesNotThrow(() => p.V.renderStrip(app, LOCATION, { ...TOLD, demo: false }));
    assert.deepEqual(p.openPieces(), []);
    assert.doesNotMatch(p.body.innerHTML, /bv3-strip-piece|Every table is booked/, 'in class no piece is drawn at all');
});

// ---------------------------------------------------------------------------
// Wiring and the assumption it rests on.
// ---------------------------------------------------------------------------

test('the memory is per station, and the open piece is read before the block is redrawn', () => {
    const b = code(BV3);
    const words = b.slice(b.indexOf('function words(app, vocabulary) {'), b.indexOf('function toggleWord(chip) {'));
    assert.match(words, /if \(wordMemo\.key !== key\) wordMemo = \{ key: key, open: -1 \};/, 'reset only on a new station');
    const strip = b.slice(b.indexOf('function renderStrip(app, location, s) {'), b.indexOf('function clearStrip() {'));
    const iRead = strip.indexOf(".bv3-tile-btn[aria-expanded=\"true\"]");
    const iDraw = strip.indexOf('body.innerHTML = stripHTML(');
    const iOpen = strip.indexOf('if (btn) setPiece(btn, true);');
    assert.ok(iRead !== -1 && iDraw !== -1 && iOpen !== -1, 'wiring missing');
    assert.ok(iRead < iDraw, 'the open piece must be read BEFORE the block is redrawn');
    assert.ok(iDraw < iOpen, 'and opened again AFTER');
    // The restore matches on the region's id, not on an onclick string.
    assert.match(strip, /\.bv3-tile-btn\[aria-controls="' \+ openId \+ '"\]/);
});

test('setLanguage repaints synchronously, as a translation pass', () => {
    // The page is rebuilt on the line that follows the flag. If
    // renderCurrentLocation or showRoleActions ever became async, the memory
    // would be read before the page existed and the open state lost.
    assert.match(APP, /\n    renderCurrentLocation\(\) \{/, 'renderCurrentLocation must not be async');
    assert.match(APP, /\n    showRoleActions\(\) \{/, 'showRoleActions must not be async');
    const at = APP.indexOf('// Re-render current view if a scenario is active');
    assert.notEqual(at, -1, 'the setLanguage re-render site moved');
    const block = code(APP.slice(at, APP.indexOf('} else if (this.currentScenario && completionActive) {', at)));
    assert.match(block, /this\._retranslating = true;\s*try \{\s*this\.renderCurrentLocation\(\);\s*\} finally \{\s*this\._retranslating = false;\s*\}/);
    assert.ok(!/MarsBriefingV2|restoreTab|currentTab/.test(block), 'no tab to capture and restore any more');
});
