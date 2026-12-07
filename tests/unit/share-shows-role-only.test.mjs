/**
 * A teammate's "Mark shared" press shows the sharer's role and a tick, and
 * nothing the sharer holds.
 *
 * In the AR_ASYMMETRIC arm each student holds a piece of the story that the
 * others have to hear about. The share button records that a student passed
 * their piece on: markInfoShared() publishes the student's roles to the
 * teamShares doc, and every teammate's device applies them through
 * RashomonNarrative.applyRemoteShare. That call looked the sharer's
 * perspective up in the device's own copy of the scenario and dispatched
 * perspective-shared with its timeframe and key detail, and two listeners
 * put that text on screen:
 *
 *   - renderTimelineAssembly (app.js) printed the timeframe and the first
 *     80 characters of the key detail on the Story Timeline row, on every
 *     teammate's device, the moment the press landed;
 *   - the NPC acknowledgement on the AR page (dialogue-system.js) read the
 *     timeframe out: "Good, now the team knows about <timeframe> from the
 *     Narrator."
 *
 * The dormant timeline cards in collaboration-ui.js (createTimelineAssemblyPanel,
 * which no page mounts) printed the same two strings.
 *
 * Now the remote event carries the role and empty text, the Story Timeline
 * row is the role's name and a tick, the cards match it, and the NPC names
 * the role only. The sharer's own device and the research record are as
 * they were (case 7).
 *
 * The real modules run here: rashomon-narrative.js and dialogue-system.js in
 * node:vm, renderTimelineAssembly lifted from app.js, collaboration-ui.js in
 * node:vm.
 *
 * Fails against the unmodified tree: cases 1 to 6 (6 of 7). Case 7 pins
 * what the fix leaves alone.
 *
 * Cases 2, 3 and 4 rewritten 3 Dec 2026 for the v3 station page: the Story
 * Timeline became the team block, drawn by js/briefing-v3.js renderStrip
 * from app.js renderTimelineAssembly. They now run that real pair on the
 * device (brief-model.js and briefing-v3.js loaded, the block's host
 * stubbed) and pin the same rule there: a teammate's share shows the
 * sharer's role and a tick ("Told"), the count, and nothing the sharer
 * holds, in English and in Greek (each role named in the nominative, the
 * waiting ones "Όχι ακόμα"), and the device's own share follows the same
 * rule. Markup only changed: the rule is the same.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): a class tile that prints
 * the shared role's key detail, or its timeframe, fails cases 2 to 4.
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
const RN = read('ar-app/js/rashomon-narrative.js');
const DLG = read('ar-app/js/dialogue-system.js');
const COLLAB = read('ar-app/js/collaboration-ui.js');
const APP = read('ar-app/app.js');

/** A method body, brace-matched from its signature. */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

// The Narrator's private piece. The key detail is longer than the 80
// characters the timeline used to print, so a cut excerpt is caught too.
const NARRATOR = {
    timeframe: { en: '12:15 PM — THE CUSTOMER COMPLAINT', el: '12:15 — Η ΚΑΤΑΓΓΕΛΙΑ ΤΟΥ ΠΕΛΑΤΗ' },
    keyDetail: {
        en: 'The cooler door has been propped open with a crate since the morning delivery, and the seal is torn.',
        el: 'Η πόρτα του ψυγείου μένει ανοιχτή με ένα τελάρο από την πρωινή παράδοση, και το λάστιχο έχει σκιστεί.',
    },
};
const other = (role) => ({
    timeframe: { en: role.toUpperCase() + ' TIME', el: role + ' ώρα' },
    keyDetail: { en: role + ' private detail', el: role + ' ιδιωτική λεπτομέρεια' },
});
const SCENARIO = {
    id: 'test-share-01',
    locations: [{ content: { narrativePerspectives: {
        navigator: other('navigator'), narrator: NARRATOR,
        recorder: other('recorder'), critic: other('critic'),
    } } }],
};

/** Every 20-character window of a string: any excerpt of it shows up as one. */
const windows = (s) => {
    const out = [];
    for (let i = 0; i + 20 <= s.length; i += 5) out.push(s.slice(i, i + 20));
    return out;
};
const assertNoPrivateText = (html, lang, what) => {
    const tf = NARRATOR.timeframe[lang];
    const kd = NARRATOR.keyDetail[lang];
    assert.ok(!html.includes(tf), `${what}: the sharer's timeframe is on screen`);
    for (const w of windows(kd)) {
        assert.ok(!html.includes(w), `${what}: part of the sharer's key detail is on screen ("${w}")`);
    }
};

const el = () => ({
    className: '', textContent: '', innerHTML: '', onclick: null, style: {},
    classList: { add() {}, remove() {}, contains: () => false },
    appendChild() {}, addEventListener() {}, setAttribute() {}, getAttribute: () => null,
    querySelector: () => null, querySelectorAll: () => [],
});

/**
 * One device: the real RashomonNarrative (and, when asked, the real dialogue
 * system) on a page whose document delivers events to its listeners.
 */
function device({ lang = 'en', withDialogue = false } = {}) {
    const listeners = new Map();
    const dispatched = [];
    const nodes = {
        'dialogue-container': el(), 'dialogue-text': el(), 'dialogue-options': el(),
        'npc-avatar': el(), 'npc-name': el(), 'npc-role': el(),
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Object, Array, String, Number, Boolean, JSON, Math, Date, Map, Set, RegExp, parseFloat, parseInt,
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
        CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
        document: {
            getElementById: (id) => nodes[id] || null,
            createElement: () => el(),
            addEventListener: (type, fn) => {
                if (!listeners.has(type)) listeners.set(type, []);
                listeners.get(type).push(fn);
            },
            dispatchEvent: (e) => {
                dispatched.push(e);
                for (const fn of (listeners.get(e.type) || []).slice()) fn(e);
                return true;
            },
        },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        addEventListener() {}, dispatchEvent: () => true,
        ConditionSystem: { isAsymmetric: () => true, shouldShowTimelineAssembly: () => true },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(RN, ctx, { filename: 'rashomon-narrative.js' });
    if (withDialogue) {
        vm.runInContext(DLG, ctx, { filename: 'dialogue-system.js' });
        for (const fn of (listeners.get('DOMContentLoaded') || []).slice()) fn({ type: 'DOMContentLoaded' });
    }
    const R = ctx.window.RashomonNarrative;
    R.setLanguage(lang);
    R.init(SCENARIO, 'navigator', 0, { teamId: 'T1', sessionNumber: 1, teamSize: 4 });
    return {
        R,
        nodes,
        shares: () => dispatched.filter((e) => e.type === 'perspective-shared'),
    };
}

const escape = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

/**
 * The real renderTimelineAssembly on a device, drawing through the real team
 * block (brief-model.js, briefing-v3.js), returning what the block shows.
 */
function storyTimeline(R, lang = 'en') {
    const blockBody = { innerHTML: '', querySelector: () => null };
    let built = false;
    const host = {
        hidden: true,
        set innerHTML(v) { built = /bv3-strip-body/.test(v); },
        querySelector: (sel) => (!built ? null : sel === '.bv3-strip-body' ? blockBody : sel === '.bv3-strip-live' ? { textContent: '' } : null),
    };
    const page = {
        console: { log() {}, warn() {}, error() {} }, Date,
        document: { addEventListener() {}, getElementById: (id) => (id === 'rashomon-timeline-panel' ? host : null) },
        ConditionSystem: { getCondition: () => 'AR_ASYMMETRIC', shouldShowTimelineAssembly: () => true },
        RashomonNarrative: R,
    };
    page.window = page;
    page.globalThis = page;
    vm.createContext(page);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) vm.runInContext(read('ar-app/' + f), page);
    const fn = new Function('window', 'return function ' + body(APP, '    renderTimelineAssembly() {'));
    const app = {
        currentLanguage: lang, currentRole: 'navigator', teamId: 'T1',
        currentScenario: SCENARIO, currentLocationIndex: 0,
        _sharedInformation: () => false, _isGuestSolo: () => false,
        _rosterMembers: () => [], _getTeamSize: () => 4,
        _getEffectiveRoles: () => ['navigator'],
        _escapeHtml: escape,
    };
    fn(page).call(app);
    return built ? blockBody.innerHTML : '';
}
/** One tile of the team block, by the role's name as drawn. */
const tile = (html, name) => (html.match(new RegExp('<li class="bv3-tile[^"]*"[^>]*><span class="bv3-tile-name">(?:(?!</li>)[\\s\\S])*?<span>' + name + '</span>(?:(?!</li>)[\\s\\S])*?</li>')) || [''])[0];

/** The real collaboration-ui.js timeline cards for the device's assembled timeline. */
function timelineCards(R) {
    const mkEl = () => {
        const node = el();
        Object.defineProperty(node, 'innerHTML', {
            get() { return node._html || ''; }, set(v) { node._html = v; },
        });
        return node;
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {},
        document: {
            createElement: () => mkEl(), getElementById: () => null,
            body: { appendChild() {} }, head: { appendChild() {} },
            querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
        },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.ConditionSystem = { shouldShowTimelineAssembly: () => true, isAsymmetric: () => true };
    vm.createContext(ctx);
    vm.runInContext(COLLAB, ctx, { filename: 'collaboration-ui.js' });
    return ctx.window.CollabUI.createTimelineAssemblyPanel(R.assemblePerspectives('en')).innerHTML;
}

test('case 1: a teammate\'s share reaches the device as a role, with no perspective text', () => {
    for (const lang of ['en', 'el']) {
        const d = device({ lang });
        d.R.applyRemoteShare('narrator', 'described_it', Date.now());
        const ev = d.shares().pop();
        assert.ok(ev, `${lang}: a perspective-shared event is still dispatched`);
        assert.equal(ev.detail.role, 'narrator');
        assert.equal(ev.detail.remote, true);
        assert.equal(ev.detail.timeframe, '', `${lang}: the event carried the sharer's timeframe`);
        assert.equal(ev.detail.keyDetail, '', `${lang}: the event carried the sharer's key detail`);
    }
});

test('case 2: the Story Timeline row is the sharer\'s role and a tick', () => {
    const d = device();
    d.R.applyRemoteShare('narrator', 'described_it', Date.now());
    const html = storyTimeline(d.R, 'en');
    assert.ok(html, 'the team block is drawn');
    assertNoPrivateText(html, 'en', 'team block');
    const row = tile(html, 'Narrator');
    assert.ok(row, 'the row names the role that shared');
    assert.match(row, /<span class="bv3-tile-state"><span class="micon micon-check" aria-hidden="true"><\/span><span>Told<\/span><\/span>/,
        'and carries the tick');
    assert.doesNotMatch(row, /<button|bv3-strip-piece/, 'and opens nothing in class');
    // The rest of the block: the count, and the others waiting.
    assert.ok(html.includes('1 of 4 told'));
    for (const role of ['Navigator', 'Recorder', 'Critic']) {
        assert.match(tile(html, role), /<span>Not yet<\/span>/, `the ${role} row still waits`);
    }
});

test('case 3: the Greek timeline names the role in the nominative, with nothing of the piece', () => {
    const d = device({ lang: 'el' });
    d.R.applyRemoteShare('narrator', 'described_it', Date.now());
    const html = storyTimeline(d.R, 'el');
    assertNoPrivateText(html, 'el', 'Greek team block');
    assert.match(tile(html, 'Αφηγητής'), /<span>Ειπώθηκε<\/span>/, 'Αφηγητής, in the nominative, told');
    for (const name of ['Πλοηγός', 'Καταγραφέας', 'Κριτικός']) {
        assert.match(tile(html, name), /<span>Όχι ακόμα<\/span>/, name + ' waits, also named in the nominative');
    }
    assert.ok(html.includes('1 από 4 ειπώθηκαν'));
});

test('case 4: every shared row follows the rule, the device\'s own share too', () => {
    // The block is the same on every device of the team, so the row cannot
    // depend on who is looking at it.
    const d = device();
    d.R.markPerspectiveShared('navigator', 'described_it');
    d.R.applyRemoteShare('narrator', 'described_it', Date.now());
    const html = storyTimeline(d.R, 'en');
    assertNoPrivateText(html, 'en', 'team block');
    assert.ok(!html.includes('NAVIGATOR TIME') && !html.includes('navigator private detail'),
        'the own row printed its own piece');
    assert.match(tile(html, 'Navigator'), /<span class="bv3-tag">You<\/span>[\s\S]*<span>Told<\/span>/);
    assert.match(tile(html, 'Narrator'), /<span>Told<\/span>/);
    assert.ok(html.includes('2 of 4 told'));
});

test('case 5: the timeline cards in collaboration-ui.js follow the same rule', () => {
    const d = device();
    d.R.applyRemoteShare('narrator', 'described_it', Date.now());
    const html = timelineCards(d.R);
    assertNoPrivateText(html, 'en', 'timeline card');
    assert.ok(html.includes('rashomon-timeline-card'), 'the shared card still renders');
    assert.match(html, />Narrator<\/div>\s*<div[^>]*>✓<\/div>/, 'with the role and a tick');
});

test('case 6: the NPC acknowledges a teammate\'s share by role only', () => {
    const d = device({ withDialogue: true });
    d.R.applyRemoteShare('narrator', 'described_it', Date.now());
    const said = d.nodes['dialogue-text'].textContent;
    assert.ok(said, 'the NPC still acknowledges the share');
    assert.ok(!said.includes(NARRATOR.timeframe.en), 'the NPC read out the sharer\'s timeframe: ' + said);
    assert.equal(said, 'Good, the Narrator has shared their perspective.');
});

test('case 7: the sharer\'s own device and the research record are unchanged', () => {
    // The local share still carries the device's own perspective (it is the
    // student's own piece), and the in-memory sharing record keeps both fields.
    const d = device();
    d.R.markPerspectiveShared('narrator', 'described_it');
    const ev = d.shares().pop();
    assert.equal(ev.detail.role, 'narrator');
    assert.equal(ev.detail.timeframe, NARRATOR.timeframe.en);
    assert.equal(ev.detail.keyDetail, NARRATOR.keyDetail.en);
    const row = d.R._sharingHistory[0];
    assert.equal(row.role_shared, 'narrator');
    assert.equal(row.timeframe, NARRATOR.timeframe.en);
    assert.equal(row.keyDetail, NARRATOR.keyDetail.en);
    assert.equal(row.sharing_order, 1);
});
