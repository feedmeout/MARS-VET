/**
 * The open demo's student view tells one story.
 *
 * The three teammates in the open demo are simulated and say nothing unless the demo
 * makes them. So that a visitor meets a consistent lesson, the demo (and only the
 * demo: js/demo-mode.js sets MARSVET_DEMO_SIMULATED_TEAM for the open demo's student
 * entry; nothing in a real class changes what it shows or records):
 *
 *   1. The team block (js/briefing-v3.js renderStrip, drawn by app.js
 *      renderTimelineAssembly) shows each told teammate's tile, opening to that
 *      teammate's piece, worded for the team (no "Your torn piece", no "Share this
 *      with your team", no role marker), in the station's time order, under a demo
 *      note; in class a tile is the role and a tick and nothing the sharer holds.
 *      The visitor's own piece is on their card, so their tile is "You" and opens
 *      nothing. Pieces are short, so an opened piece is shown in full, never cut.
 *      Greek pieces are the Greek cards.
 *   2. Scenario Complete counts the simulated team ("All 4 role seats filled", "4/4
 *      perspectives shared"), takes its counts from the run's own records and closes
 *      with the stations' report scores.
 *   3. At a decision a visitor who is not the Recorder gets an answer: the simulated
 *      Recorder confirms the visitor's suggestion after five seconds.
 *   4. The report follows the class rule (owner, 12 December 2026: the demo
 *      follows the rules of the app): a visitor who holds the Recorder's role
 *      writes it, under one line from each teammate ("Demo: you write for the
 *      team."); in any other role the visitor watches the form fill in as the
 *      simulated Recorder writes it (js/demo-mode.js 7.), under the same lines
 *      ("What your teammates told you").
 *   5. The progress page says its numbers are an example, and no sample team is
 *      "(You)".
 *   6. "Great work, Team Demo!" is not shown right after 21 % and 36 %, and no
 *      "About 25 seconds left" notice follows a sent report (a sent report ends the
 *      station's phase notices). Both hold for every class
 *      (report-form-every-class.test.mjs); the tests below pin the demo's run of the
 *      rule.
 *
 * On the writing page a long piece still folds under its first words (app.js
 * _demoPieceHTML); the text goes on from the next word and the "…" goes when the
 * piece opens, so its first words are not read twice.
 *
 * Executed for real where it can be: the App methods, the real catalogue, role
 * marker, visibility predicate and Rashomon engine, installOpenDemoStudent, the
 * decision system's mirror and the real LeaderboardUI run in node:vm realms with
 * small stubs.
 *
 * Mutations that must fail: a piece drawn in class too fails case 1; the demo piece
 * without the team wording fails cases 1 and 2; the visitor's own tile opening their
 * piece fails case 1; a piece cut to its first 90 characters fails cases 1 and 2.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const APP = appSource();
const DEMO = read('ar-app/js/demo-mode.js');
const DS = read('ar-app/js/decision-system.js');
const I18N = read('ar-app/js/login-i18n.js');
const SV = read('ar-app/scene-viewer.html');
const PROG = read('ar-app/student-progress.html');

/** A class method of `src` ("    name(args) { … }"), as object-literal source. */
function methodSource(src, name) {
    const start = src.indexOf('\n    ' + name + '(');
    assert.notEqual(start, -1, `${name} must exist`);
    let i = src.indexOf('{', start);
    let depth = 0, inStr = null;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { i = src.indexOf('\n', i); continue; }
        if (c === '/' && n === '*') { i = src.indexOf('*/', i) + 1; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return src.slice(start + 5, i + 1); }
    }
    assert.fail(`unbalanced braces extracting ${name}`);
}

/** A tiny DOM: elements register by id, so getElementById finds what the code made. */
function miniDom() {
    const byId = new Map();
    const el = (tag = 'div') => {
        const node = {
            tagName: tag.toUpperCase(), children: [], parentNode: null, style: {}, attrs: {},
            innerHTML: '', textContent: '', hidden: false, focused: false, scrolled: null,
            classList: { contains: () => false, add() {}, remove() {} },
            appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
            insertBefore(c, ref) {
                const at = this.children.indexOf(ref);
                this.children.splice(at === -1 ? this.children.length : at, 0, c);
                c.parentNode = this;
                return c;
            },
            contains(c) { return this.children.includes(c); },
            remove() {
                if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
                if (this._id) byId.delete(this._id);
            },
            setAttribute(k, v) { this.attrs[k] = String(v); },
            getAttribute(k) { return this.attrs[k]; },
            addEventListener() {},
            querySelector: () => null,
            querySelectorAll: () => [],
            scrollIntoView(o) { this.scrolled = o || {}; },
            focus() { this.focused = true; doc.activeElement = this; },
            getBoundingClientRect: () => ({ width: 100, height: 30, top: 0 }),
        };
        Object.defineProperty(node, 'id', {
            get() { return this._id || ''; },
            set(v) { this._id = v; byId.set(v, this); },
        });
        return node;
    };
    const doc = {
        activeElement: null,
        getElementById: (id) => byId.get(id) || null,
        createElement: (t) => el(t),
        querySelector: (sel) => (doc._query || {})[sel] || null,
        querySelectorAll: () => [],
        addEventListener() {},
        dispatchEvent() {},
        _query: {},
    };
    return { doc, el };
}

/**
 * The student app's methods named, on the real catalogue, role marker,
 * visibility predicate, ConditionSystem and Rashomon engine, in one realm.
 */
function appRealm({ demo = true, lang = 'en', role = 'navigator', scenarioId = 'week0-ministry-01', loc = 0, methods = [], extra = {} } = {}) {
    const { doc, el } = miniDom();
    const cells = new Map();
    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} },
        document: doc,
        localStorage: { getItem: (k) => (cells.has(k) ? cells.get(k) : null), setItem: (k, v) => cells.set(k, String(v)), removeItem: (k) => cells.delete(k) },
        CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
        setTimeout: () => 0, clearTimeout() {}, Date, Math, JSON, Promise,
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.self = ctx;
    withMV(vm.createContext(ctx));
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js', 'js/role-marker.js',
        // The station page (the team block is drawn by briefing-v3.js).
        'js/brief-model.js', 'js/briefing-v3.js',
        'js/ar-hotspots.js', 'js/condition-system.js', 'js/rashomon-narrative.js',
        // The loupe's sentences for the teammates' findings (the demo loads
        // the station's scene config on the page; here it is loaded first).
        'js/ar-scenes/week0-ministry-01_calibration_office.js', 'js/ar-scenes/week0-ministry-01_licensing_counter.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    if (demo) {
        ctx.MARSVET_DEMO_SIMULATED_TEAM = true;
        ctx.MARSVET_DEMO_FOLLOWS_CLASS_INFO = true;
    }
    // The open demo's ConditionSystem answers (js/demo-mode.js): a role-divided
    // class gives the jigsaw; no arm is recorded.
    ctx.ConditionSystem.isAsymmetric = () => true;
    ctx.ConditionSystem.shouldShowTimelineAssembly = () => true;
    const scenario = ctx.SCENARIOS_DATA['hvac-refrigeration'].scenarios.find((s) => s.id === scenarioId);
    const names = ['renderTimelineAssembly', '_demoSaidLine', '_clearDemoTellTimer',
        '_renderDemoTeamShared', '_visibilityCondition', 'getText', '_roleLabel', '_isDesignatedWriter', ...methods];
    vm.runInContext('globalThis.__app = {' + [...new Set(names)].map((n) => methodSource(APP, n)).join(',\n') + '};', ctx);
    const app = Object.assign(ctx.__app, {
        currentLanguage: lang, currentRole: role, currentScenario: scenario, currentLocationIndex: loc, teamId: 'T001',
        _getEffectiveRoles() { return [this.currentRole]; },
        _rosterMembers: () => null, _getTeamSize: () => 4,
        // A team's channel, and no Recorder's seat handed on (in the demo
        // js/recorder-seat.js stands aside: the Recorder is simulated).
        _teamChannelKey: () => 'T001', _seatHolder: () => null,
        // A role-divided demo class, not a guest (the team block's two gates).
        _sharedInformation: () => false, _isGuestSolo: () => false,
        // App.escapeHTML, as written (its /'/g reads as a string to the
        // extractor above, so it is restated instead of lifted).
        escapeHTML: (s) => (s == null ? '' : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')),
    }, extra);
    // The class's static _teamWordedPiece, which the team block reaches as
    // app.constructor._teamWordedPiece (the demo's pieces, worded for the team).
    const at = APP.indexOf('\n    static _teamWordedPiece(');
    const wording = APP.slice(at + 12, APP.indexOf('\n    }\n', at) + 6);
    Object.defineProperty(app, 'constructor', { value: vm.runInContext('({' + wording + '})', ctx) });
    ctx.app = app;
    ctx.RashomonNarrative.init(scenario, role, loc, { teamSize: 4, teamId: 'T001' });
    const share = (...roles) => roles.forEach((r) => ctx.RashomonNarrative.applyRemoteShare(r, 'described_it', 1));
    // The station page's role block, and the team block's host (index.html
    // #rashomon-timeline-panel): its section, body and live line.
    const block = el();
    block.id = role + '-actions';
    const host = el();
    host.id = 'rashomon-timeline-panel';
    const body = { innerHTML: '', querySelector: () => null };
    let built = false;
    Object.defineProperty(host, 'innerHTML', { get: () => (built ? body.innerHTML : ''), set: (v) => { built = /bv3-strip-body/.test(v); } });
    host.querySelector = (sel) => (!built ? null : sel === '.bv3-strip-body' ? body : sel === '.bv3-strip-live' ? { textContent: '' } : null);
    return { ctx, app, doc, el, share, cells };
}

const panelHTML = (r) => (r.doc.getElementById('rashomon-timeline-panel') || {}).innerHTML || '';

// ---------------------------------------------------------------------------
// 1. The simulated teammates' pieces can be read.
// ---------------------------------------------------------------------------

/** A teammate's opened piece in the team block: the hidden panel its tile controls. */
const piecePanel = (html, role) => {
    const at = html.indexOf('<div class="bv3-strip-piece" id="bv3-piece-' + role + '" hidden>');
    if (at === -1) return '';
    const next = html.indexOf('<div class="bv3-strip-piece"', at + 10);
    return html.slice(at, next === -1 ? undefined : next);
};

test('the team block opens each told teammate to one spoken line in the demo, and only the tick in class', () => {
    // A simulated teammate tells one line,
    // never a block of text (the visitor hears what the
    // report asks for).
    const demo = appRealm({ role: 'navigator' });
    demo.share('navigator', 'narrator', 'recorder', 'critic');
    demo.app.renderTimelineAssembly();
    const html = panelHTML(demo);
    assert.match(html, /4 of 4 told/);
    assert.match(html, /All four told\. Write the report together\./);
    for (const role of ['narrator', 'recorder', 'critic']) {
        assert.match(html, new RegExp('<button type="button" class="bv3-tile-btn" aria-expanded="false" aria-controls="bv3-piece-' + role + '"'), role + ' opens');
    }
    const narrator = piecePanel(html, 'narrator');
    // The training mission's pinned piece is short: said whole, as speech,
    // in its two speaking frames (the texts are short), without the
    // lead-in that names the paper and without the closing.
    assert.match(narrator, /<p class="bv3-said"[^>]*><span class="bv3-said-who">[^]*?Narrator<\/span><\/span><q class="bv3-said-line">My record shows the Bureau-Tron beeping politely\. It does not show why\.<\/q><\/p>/);
    assert.doesNotMatch(narrator, /bv3-clue|bv3-key|The torn piece/, 'no card, no key detail box, no lead-in');
    // The visitor's own piece is on their card: their tile is "You" and opens nothing.
    assert.match(html, /<li class="bv3-tile is-told is-mine"[^>]*><span class="bv3-tile-name">[^]*?Navigator<\/span><span class="bv3-tag">You<\/span>/);
    assert.ok(!html.includes('bv3-piece-navigator') && !html.includes('Inspector Pixel loading'), 'not repeated in the block');
    const at = (s) => { const i = html.indexOf(s); assert.ok(i !== -1, s); return i; };
    assert.ok(at('the Bureau-Tron beeping') < at('ERROR 4.4') && at('ERROR 4.4') < at('Form 4-4 filed'), 'in the station’s time order');
    assert.doesNotMatch(html, /Your torn piece|Share this with your team|NARRATOR ONLY/, 'the card’s words to its holder are left out');
    assert.match(html, /Demo: tap a teammate to see what they said\./);

    // A real class: the role and a tick, and nothing the sharer holds.
    const cls = appRealm({ role: 'navigator', demo: false });
    cls.share('navigator', 'narrator', 'recorder', 'critic');
    cls.app.renderTimelineAssembly();
    const plain = panelHTML(cls);
    assert.match(plain, /4 of 4 told/);
    assert.match(plain, /All four told\./);
    assert.doesNotMatch(plain, /09:0|09:1|beeping|bv3-strip-piece|bv3-tile-btn|bv3-said|Demo:/);
});

test('in Greek the line is the Greek card’s; a long piece is said as its key detail’s opening', () => {
    const el = appRealm({ role: 'critic', lang: 'el' });
    el.share('narrator');
    el.app.renderTimelineAssembly();
    const html = panelHTML(el);
    assert.match(piecePanel(html, 'narrator'), /<q class="bv3-said-line">Το αρχείο μου δείχνει την Bureau-Tron να κάνει ευγενικά μπιπ\. Δεν δείχνει γιατί\.<\/q>/);
    assert.doesNotMatch(html, /Το κομμάτι της αναφοράς σας γράφει|Μοιραστείτε το με την ομάδα σας/);
    assert.match(html, /Δοκιμή: πάτησε έναν συμπαίκτη για να δεις τι είπε\./);

    // A piece past 30 words is said as the role's key detail. No built-in piece
    // runs so long, so the case lengthens Week 2's Narrator piece and key detail in the realm.
    const long = appRealm({ role: 'navigator', scenarioId: 'hvac-refrigeration-02' });
    const loc = long.app.currentScenario.locations[0];
    const info = loc.content.roleExclusiveInfo.narrator;
    loc.content.roleExclusiveInfo.narrator = Object.assign({}, info, {
        en: info.en + '\nMy record also shows ' + 'a long list of calls and notes, '.repeat(12).trim() + '.'
    });
    const np = loc.content.narrativePerspectives.narrator;
    loc.content.narrativePerspectives.narrator = Object.assign({}, np, {
        keyDetail: { en: np.keyDetail.en + ' Then the team checked every log, every call and every note from the night shift before anyone touched the controller or the door again.', el: np.keyDetail.el }
    });
    long.share('narrator');
    long.app.renderTimelineAssembly();
    const lh = piecePanel(panelHTML(long), 'narrator');
    const authored = long.ctx.MARSVET_RoleMarker.stripLeading(loc.content.roleExclusiveInfo.narrator.en);
    assert.ok(authored.split(/\s+/).length > 30, 'the premise: a piece past 30 words');
    const key = long.ctx.MARSVET_BriefModel.forRole(loc, 'narrator', 'en').keyDetail;
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    assert.ok(key.split(/\s+/).length > 30, 'the premise: a key detail past 30 words');
    // The line is the key detail's opening sentence, as many sentences as
    // fit 30 words (always the first).
    const first = key.split(/(?<=[.!?])\s+/)[0];
    assert.ok(lh.includes('<q class="bv3-said-line">' + esc(first) + '</q>'), 'one line: the key detail’s opening: ' + first);
    assert.ok(first.split(/\s+/).length <= 30);
    const second = authored.split('\n').map((l) => l.trim()).filter(Boolean)[1] || '';
    assert.ok(second && !lh.includes(esc(second)), 'not the piece itself');
});

/** The writing page's realm: the form in its parent, the lines at once unless a test asks for the stagger. */
function writingRealm(opts, stagger = 0) {
    const r = appRealm(opts);
    const area = r.el();
    const parent = r.el();
    parent.appendChild(area);
    r.doc._query['#writing-screen .writing-area'] = area;
    if (stagger === 0) r.app._demoTellStaggerMs = 0;
    return Object.assign(r, { area, parent });
}

test('the writing page says, above the form, one line from each teammate who told, in the station’s time order', () => {
    const r = writingRealm({ role: 'navigator' });
    r.share('navigator', 'narrator', 'recorder', 'critic');
    r.app._renderDemoTeamShared();
    const box = r.doc.getElementById('writing-demo-shared');
    assert.ok(box, 'the lines are made');
    assert.equal(r.parent.children.indexOf(box), r.parent.children.indexOf(r.area) - 1, 'right above the form');
    const html = box.innerHTML;
    assert.match(html, /^<p class="wd-tells-lead">What your teammates told you<\/p>/, 'a Navigator watches the Recorder write');
    assert.match(html, /<q class="wd-tell-line" lang="en">My record shows the Bureau-Tron beeping politely\. It does not show why\.<\/q>/);
    assert.equal((html.match(/class="wd-tell"/g) || []).length, 3, 'one line per teammate, none for the visitor');
    assert.doesNotMatch(html, /Inspector Pixel loading|\(You\)/, 'not the visitor’s own piece');
    assert.doesNotMatch(html, /Found in the scene|<details|What your team shared|simulated/, 'no box of pieces, no findings, no note');
    const at = (t) => { const i = html.indexOf(t); assert.ok(i !== -1, t); return i; };
    assert.ok(at('the Bureau-Tron beeping') < at('ERROR 4.4') && at('ERROR 4.4') < at('Form 4-4 filed'), 'in the station’s time order');
    // Station 2: the route code and the motto the application asks for.
    const s2 = writingRealm({ role: 'critic', loc: 1 });
    s2.share('navigator', 'narrator');
    s2.app._renderDemoTeamShared();
    const b2 = s2.doc.getElementById('writing-demo-shared').innerHTML;
    assert.match(b2, /MA-45/);
    assert.match(b2, /Four voices, one story\./);

    // The Recorder writes, from the same lines.
    const rec = writingRealm({ role: 'recorder' });
    rec.share('navigator', 'narrator', 'critic');
    rec.app._renderDemoTeamShared();
    const rh = rec.doc.getElementById('writing-demo-shared').innerHTML;
    assert.match(rh, /^<p class="wd-tells-lead">Demo: you write for the team\.<\/p>/);
    assert.equal((rh.match(/class="wd-tell"/g) || []).length, 3, 'one line per teammate');

    // No lines in class, or in a class on Shared information (every brief
    // carries all four pieces there).
    const cls = writingRealm({ role: 'navigator', demo: false });
    cls.share('narrator');
    cls.app._renderDemoTeamShared();
    assert.equal(cls.doc.getElementById('writing-demo-shared'), null);
    const shared = writingRealm({ role: 'navigator' });
    shared.ctx.ConditionSystem.shouldShowTimelineAssembly = () => false;
    shared.share('narrator');
    shared.app._renderDemoTeamShared();
    assert.equal(shared.doc.getElementById('writing-demo-shared'), null);
});

test('in Greek mode the lines stay in English, as the report is written', () => {
    const s2 = writingRealm({ role: 'critic', loc: 1, lang: 'el' });
    s2.share('navigator', 'narrator');
    s2.app._renderDemoTeamShared();
    const b2 = s2.doc.getElementById('writing-demo-shared').innerHTML;
    assert.match(b2, /<q class="wd-tell-line" lang="en">[^<]*MA-45/);
    assert.match(b2, /<q class="wd-tell-line" lang="en">[^<]*Four voices, one story\./);
    assert.doesNotMatch(b2, /Τέσσερις φωνές/);
    assert.equal(s2.app.currentLanguage, 'el', 'the page language is untouched');
});

test('on arrival the lines come one at a time, the next teammate shown as speaking; a repaint keeps them', () => {
    const r = writingRealm({ role: 'navigator' }, 'stagger');
    const timers = [];
    r.ctx.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
    r.ctx.clearTimeout = () => {};
    r.share('narrator', 'recorder', 'critic');
    r.app._renderDemoTeamShared();
    const lines = () => (r.doc.getElementById('writing-demo-shared').innerHTML.match(/class="wd-tell"/g) || []).length;
    const speaking = () => /class="wd-tell is-speaking" aria-hidden="true"/.test(r.doc.getElementById('writing-demo-shared').innerHTML);
    assert.equal(lines(), 1, 'the first line at once');
    assert.ok(speaking(), 'the next teammate is speaking');
    assert.equal(timers.length, 1);
    assert.equal(timers[0].ms, 2500);
    timers.shift().fn();
    assert.equal(lines(), 2);
    assert.ok(speaking());
    timers.shift().fn();
    assert.equal(lines(), 3);
    assert.ok(!speaking(), 'everyone has spoken');
    assert.equal(timers.length, 0, 'nothing more to wait for');
    r.app._renderDemoTeamShared();
    assert.equal(lines(), 3, 'a repaint (a language toggle, a new share) keeps what is on screen');
    assert.equal(timers.length, 0);
    // The box is a live region, so a screen reader hears each line arrive.
    assert.equal(r.doc.getElementById('writing-demo-shared').getAttribute('aria-live'), 'polite');
});

// ---------------------------------------------------------------------------
// 4. The Recorder writes, in the demo as in class; any other role watches.
// ---------------------------------------------------------------------------

/** _applyWritingRoleGate with every collaborator stubbed, recording what it did. */
function writingGate({ demo, role, closed = false }) {
    const { doc, el } = miniDom();
    const calls = [];
    const area = el();
    area.classList = { add: (c) => calls.push('readonly-on:' + c), remove: (c) => calls.push('readonly-off:' + c) };
    doc._query['.writing-area'] = area;
    const submit = el(); submit.id = 'submit-btn';
    const saving = el(); saving.id = 'writing-autosave-indicator';
    const ctx = { window: {}, document: doc, console, LA: null };
    ctx.window = ctx;
    if (demo) ctx.MARSVET_DEMO_SIMULATED_TEAM = true;
    ctx.i18nT = (k, f) => f;
    withMV(vm.createContext(ctx));
    vm.runInContext('globalThis.__g = {' + ['_applyWritingRoleGate', '_isDesignatedWriter', '_seatHolder', '_penLine']
        .map((n) => methodSource(APP, n)).join(',\n') + '};', ctx);
    const app = Object.assign(ctx.__g, {
        currentRole: role, currentLanguage: 'en', teamId: 'T001',
        _ensureWritingGateStyle() {}, _ensureDraftInputWired() {}, _healTeamIdFromRoster() {},
        _teamChannelKey: () => 'T001', _getEffectiveRoles() { return [this.currentRole]; },
        _revisionReadOnly: () => false,
        _reportClosed: () => closed,
        _setWritingSurfacesReadOnly: (v) => calls.push('surfaces-readonly:' + v),
        _applyResponsePlaceholder: (v) => calls.push('placeholder-writer:' + v),
        _unsubscribeTeamDraft() {}, _subscribeTeamDraft: () => calls.push('watch'),
        _seedFallbackFromRecorder() {}, _publishDraft() {},
        _roleLabel: (r) => r,
        _applyDemoWriterNote: (show) => calls.push('demo-note:' + show),
        // A student in the research (RECORDER-NOT-IN-RESEARCH).
        _collectionWithdrawn: () => false,
        _writerNotInResearch: () => false,
    });
    app._applyWritingRoleGate();
    return { app, calls, saving, submit, banner: doc.getElementById('writing-role-gate') };
}

test('in the demo, as in class, the Recorder writes and every other role watches the form fill in', () => {
    const text = (banner) => banner.children.map((row) => row.children.map((c) => c.textContent).join('')).join(' ');
    for (const demo of [true, false]) {
        const rec = writingGate({ demo, role: 'recorder' });
        assert.ok(rec.calls.includes('surfaces-readonly:false'), 'the Recorder writes');
        assert.ok(rec.calls.includes('demo-note:false'), 'no note (an older build\'s goes)');
        assert.ok(!rec.calls.includes('watch'), 'and watches nobody');
        assert.equal(rec.banner, null);
        assert.equal(rec.saving.style.display, '', 'the writer keeps "Auto-saving as you type"');
        for (const role of ['navigator', 'narrator', 'critic']) {
            const d = writingGate({ demo, role });
            const where = (demo ? 'the demo: ' : 'a class: ') + role;
            assert.ok(d.calls.includes('surfaces-readonly:true'), where + ' watches');
            assert.ok(d.calls.includes('watch'), where + ' follows the live draft (in the demo the simulated Recorder writes it)');
            assert.ok(d.calls.includes('demo-note:false'), where + ': no note');
            assert.ok(d.banner, where + ': the watcher banner (no takeover link since the Recorder\'s seat, 7 Dec 2026)');
            // (_roleLabel is the role itself in this realm.)
            assert.equal(text(d.banner), 'The recorder is writing. Tell them what you found.');
            assert.equal(d.banner.children[0].children[1].style.textAlign, 'justify', where + ': running text, justified');
            assert.equal(d.saving.style.display, 'none', where + ': no "Auto-saving as you type" for one who types nothing');
            // The seat passes to them: they write, and the line comes back.
            d.app.currentRole = 'recorder';
            d.app._applyWritingRoleGate();
            assert.equal(d.saving.style.display, '', where + ': the line comes back once they write');
        }
    }
    // One gate for the demo and a class: nothing unlocks the form in the demo.
    assert.equal(APP.indexOf('_demoVisitorWrites'), -1);
    assert.equal(APP.indexOf('_writerUnlocked'), -1);
    assert.doesNotMatch(methodSource(APP, '_isDesignatedWriter') + methodSource(APP, '_applyWritingRoleGate'), /MARSVET_DEMO/);
});

// The writer's page of a report the team had sent opened for typing again,
// "Auto-saving as you type", and a second Submit reached nobody.
test('a report the team has sent is closed on every page, the writer\'s too: there to read, and the button goes on', () => {
    for (const role of ['recorder', 'navigator']) {
        const d = writingGate({ demo: false, role, closed: true });
        assert.ok(d.calls.includes('surfaces-readonly:true'), role);
        assert.ok(d.calls.includes('watch'), role + ' sees it as the team\'s record has it');
        const [icon, line] = d.banner.children[0].children;
        assert.equal(line.textContent, 'Your team has sent the report.', role);
        assert.match(icon.className, /micon-circle-check/);
        assert.equal(d.banner.children.length, 1, 'one line');
        assert.match(d.submit.innerHTML, /Continue/, role);
        assert.equal(d.saving.style.display, 'none', 'nothing is typed, so nothing saves as they type');
    }
});

// ---------------------------------------------------------------------------
// 3. The simulated Recorder confirms the visitor's suggestion.
// ---------------------------------------------------------------------------

function block(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, sig + ' moved');
    let depth = 0, i = src.indexOf('{', at + sig.length - 1), inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return src.slice(at, i + 1);
}

/** installOpenDemoStudent on a student page, with the stand-in's query listener captured. */
function openDemo({ role = 'navigator', page = '/scene-viewer.html', decisions = {} } = {}) {
    const cells = new Map([['marsvet-team', JSON.stringify({ teamId: 'T001', role })]]);
    const timers = [];
    const store = { teamShares: {}, teamDecisions: JSON.parse(JSON.stringify(decisions)) };
    let listener = null;
    const snap = () => ({
        forEach: (cb) => Object.keys(store.teamDecisions)
            .filter((id) => store.teamDecisions[id].teamId === 'T001')
            .forEach((id) => cb({ id, data: () => JSON.parse(JSON.stringify(store.teamDecisions[id])) })),
    });
    const hold = { active: false };
    const handlers = {};
    const window = {
        location: { pathname: page, search: '?role=' + role },
        addEventListener: (type, fn) => { handlers[type] = fn; },
        decisionSystem: {
            _discussHoldActive: () => hold.active,
            teamId: 'T001', scenarioId: 'week0-ministry-01', locationIndex: 0,
            _teamDecisionDocId: (id) => 'T001__week0-ministry-01__' + id,
        },
        MARSVET_DEMO_DB: { read: () => store, mutate: (fn) => { fn(store); if (listener) listener(snap()); } },
        firebase: {
            firestore: () => ({
                collection: (name) => ({
                    where: (f, op, v) => ({
                        onSnapshot: (cb) => {
                            assert.equal(name, 'teamDecisions');
                            assert.deepEqual([f, op, v], ['teamId', '==', 'T001']);
                            listener = cb;
                            cb(snap());
                            return () => {};
                        },
                    }),
                }),
            }),
        },
    };
    const ctx = {
        window,
        localStorage: { getItem: (k) => (cells.has(k) ? cells.get(k) : null), setItem: (k, v) => cells.set(k, String(v)), removeItem: (k) => cells.delete(k) },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, getElementById: () => null },
        setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; },
        URLSearchParams, Object, Array, String, JSON, Date, Math, parseInt,
    };
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(block(DEMO, 'function installOpenDemoStudent() {') + '\ninstallOpenDemoStudent();', ctx);
    const suggest = (id, sug) => window.MARSVET_DEMO_DB.mutate((s) => {
        s.teamDecisions[id] = Object.assign(s.teamDecisions[id] || { teamId: 'T001', decisionId: id.split('__').pop() }, { suggestions: sug });
    });
    const run = (ms) => timers.splice(0).forEach((t) => { if (ms === undefined || t.ms === ms) t.f(); });
    return { store, timers, suggest, run, hold, handlers, ds: window.decisionSystem, listening: () => !!listener };
}

test('about five seconds after the visitor’s suggestion, and once the simulated teammates have suggested, the simulated Recorder confirms it, once, through the team’s decision record', () => {
    const ID = 'T001__week0-ministry-01__dp1';
    const d = openDemo({ role: 'navigator' });
    assert.ok(d.listening(), 'the AR page listens to the demo team’s decisions');
    d.suggest(ID, { navigator: 'b' });
    const answer = d.timers.filter((t) => t.ms === 5000);
    assert.equal(answer.length, 1, 'one confirmation, about five seconds on');
    d.suggest(ID, { navigator: 'c' });   // the visitor changes their mind
    assert.equal(d.timers.filter((t) => t.ms === 5000).length, 1, 'still one');
    d.run(5000);
    // The simulated Narrator and Critic have not suggested yet (the visitor sees the
    // team's badges before the answer goes in): the answer waits for them, checked each second.
    assert.equal(d.store.teamDecisions[ID].optionId, undefined, 'not before the team has suggested');
    assert.deepEqual(d.timers.map((t) => t.ms), [1000], 'looked at again a second later');
    d.suggest(ID, { navigator: 'c', narrator: 'a', critic: 'b' });
    d.run(1000);
    const doc = d.store.teamDecisions[ID];
    assert.equal(doc.optionId, 'c', 'the visitor’s latest suggestion');
    assert.equal(doc.submittedByRole, 'recorder');
    assert.equal(doc.demoSimulated, true, 'the record says the simulation answered');

    // The card closes on the visitor's tap, and opening Station Info then
    // stops its clock, so the hold never lifts: the answer comes once the
    // window's seconds have passed since the decision opened.
    const held = openDemo({ role: 'navigator' });
    held.hold.active = true;
    Object.assign(held.ds, { discussionStartTime: Date.now(), discussionWindowSeconds: 10 });
    held.suggest('T001__s__dp4', { navigator: 'a', narrator: 'b', critic: 'c' });
    held.run(5000);
    assert.equal(held.store.teamDecisions['T001__s__dp4'].optionId, undefined, 'not inside the window');
    held.ds.discussionStartTime -= 10_000;
    held.run(1000);
    assert.equal(held.store.teamDecisions['T001__s__dp4'].optionId, 'a', 'and not a minute after it');

    // Twelve seconds at most: a run whose simulated suggestions never come
    // still gets its answer.
    const slow = openDemo({ role: 'navigator' });
    slow.suggest('T001__s__dp3', { navigator: 'a' });
    slow.run(5000);
    for (let i = 0; i < 11; i++) slow.run(1000);
    assert.equal(slow.store.teamDecisions['T001__s__dp3'].optionId, undefined, 'still waiting after eleven checks');
    slow.run(1000);
    assert.equal(slow.store.teamDecisions['T001__s__dp3'].optionId, 'a', 'answered at the twelfth');

    // Like a real Recorder, not inside the decision's discussion window: the
    // answer waits for it, checked each second, so no "Discuss" clock stops
    // half-way under the answer.
    const w = openDemo({ role: 'critic' });
    w.hold.active = true;
    w.suggest('T001__s__dp2', { critic: 'a', navigator: 'b', narrator: 'c' });
    w.run(5000);
    assert.equal(w.store.teamDecisions['T001__s__dp2'].optionId, undefined, 'not while the window runs');
    assert.deepEqual(w.timers.map((t) => t.ms), [1000], 'looked at again a second later');
    w.hold.active = false;
    w.run(1000);
    assert.equal(w.store.teamDecisions['T001__s__dp2'].optionId, 'a', 'then answered');
});

test('at each decision the simulated teammates who are not the Recorder suggest, 3 s apart, never the same option, never over an answer', () => {
    const d = openDemo({ role: 'navigator' });
    assert.equal(typeof d.handlers['decision-triggered'], 'function', 'the AR page listens for decisions');
    const decision = { id: 'dp1', options: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
    d.handlers['decision-triggered']({ detail: { decision } });
    assert.deepEqual(d.timers.map((t) => t.ms).sort((x, y) => x - y), [3000, 6000], 'two teammates, 3 s apart');
    d.run();
    const sug = d.store.teamDecisions['T001__week0-ministry-01__dp1'].suggestions;
    assert.deepEqual(Object.keys(sug).sort(), ['critic', 'narrator'], 'the Narrator and the Critic; the Recorder sends');
    assert.notEqual(sug.narrator, sug.critic, 'two teammates never pick the same option');
    // The picks follow the decision's id, never the options' correctness: the
    // same decision gives the same picks, whatever option is right.
    const again = openDemo({ role: 'navigator' });
    again.handlers['decision-triggered']({ detail: { decision: { id: 'dp1', options: [{ id: 'a', correct: true }, { id: 'b' }, { id: 'c' }] } } });
    again.run();
    assert.deepEqual({ ...again.store.teamDecisions['T001__week0-ministry-01__dp1'].suggestions }, { ...sug });
    // Never over an answer already in.
    const late = openDemo({ role: 'navigator' });
    late.store.teamDecisions['T001__week0-ministry-01__dp1'] = { teamId: 'T001', decisionId: 'dp1', optionId: 'b' };
    late.handlers['decision-triggered']({ detail: { decision } });
    late.run();
    assert.equal(late.store.teamDecisions['T001__week0-ministry-01__dp1'].suggestions, undefined);
});

test('the simulated Recorder never answers for a visitor who is the Recorder, over an answer already in, or off the student pages', () => {
    const rec = openDemo({ role: 'recorder' });
    rec.suggest('T001__s__dp1', { recorder: 'a' });
    assert.equal(rec.timers.filter((t) => t.ms === 5000).length, 0, 'the visitor submits as the Recorder');

    const took = openDemo({ role: 'critic' });
    took.suggest('T001__s__dp1', { critic: 'a' });
    // An answer is in meanwhile (the guard stays even though the visitor cannot
    // send it through "No Recorder in your team?").
    took.store.teamDecisions['T001__s__dp1'].optionId = 'b';
    took.store.teamDecisions['T001__s__dp1'].submittedByRole = 'critic';
    took.run(5000);
    assert.equal(took.store.teamDecisions['T001__s__dp1'].optionId, 'b', 'never over an answer already in');
    assert.equal(took.store.teamDecisions['T001__s__dp1'].demoSimulated, undefined);

    const done = openDemo({ role: 'narrator', decisions: { 'T001__s__dp0': { teamId: 'T001', decisionId: 'dp0', suggestions: { narrator: 'a' }, optionId: 'a' } } });
    assert.equal(done.timers.filter((t) => t.ms === 5000).length, 0, 'an answered decision is left alone');

    const hub = openDemo({ role: 'navigator', page: '/hub.html' });
    assert.equal(hub.listening(), false, 'the teacher pages are not watched');
    const idx = openDemo({ role: 'navigator', page: '/index.html' });
    assert.equal(idx.listening(), true, 'the station page is');
});

test('the decision says the simulated Recorder confirmed the visitor’s suggestion, in the demo only', () => {
    const run = ({ demo, simulated = true, suggestion = 'b' }) => {
        let note = null;
        const ctx = { window: {}, console: { log() {}, warn() {} }, CustomEvent: function () {}, Date };
        ctx.window = ctx;
        ctx.dispatchEvent = () => {};
        if (demo) ctx.MARSVET_DEMO_SIMULATED_TEAM = true;
        withMV(vm.createContext(ctx));
        vm.runInContext('globalThis.__d = {' + ['_applyRemoteAnswer', '_noteDemoRecorderConfirmed', '_t', '_optionLetter'].map((n) => methodSource(DS, n)).join(',\n') + '};', ctx);
        const ds = Object.assign(ctx.__d, {
            language: 'en', answerSelected: false, optionsElement: null, decisionHistory: [],
            currentDecision: { id: 'dp1', options: [{ id: 'a', points: 0 }, { id: 'b', points: 10, isOptimal: true }, { id: 'c', points: 0 }] },
            _suggestionSelection: suggestion,
            stopTimer() {}, showFeedback() {}, _unsubscribeTeamDecision() {},
            _finalizeGateNote: (t) => { note = t; },
        });
        ds._applyRemoteAnswer({ decisionId: 'dp1', optionId: 'b', submittedByRole: 'recorder', demoSimulated: simulated || undefined });
        return note;
    };
    assert.equal(run({ demo: true }), 'Your Recorder (simulated in the demo) confirmed your suggestion: B.');
    assert.equal(run({ demo: false }), 'Answered by your Recorder.', 'a real class: as before');
    assert.equal(run({ demo: true, simulated: false }), 'Answered by your Recorder.', 'a record the simulation did not write');
    assert.equal(run({ demo: true, suggestion: 'a' }), 'Answered by your Recorder.', 'never "your suggestion" for another option');
    // Its Greek, where the AR page and the station page look it up.
    assert.match(SV, /'decision\.demoRecorderConfirmed': \{ en: 'Your Recorder \(simulated in the demo\) confirmed your suggestion: \{opt\}\.', el: '[^']+\{opt\}\.' \}/);
});

// ---------------------------------------------------------------------------
// 2 and 6. Scenario Complete: the simulated team, the run's own counts, the scores.
// ---------------------------------------------------------------------------

function completion({ demo, role = 'navigator' }) {
    const { doc, el } = miniDom();
    const msg = el('p'); msg.id = 'completion-message';
    const ctx = { window: {}, document: doc, console: { log() {}, warn() {} }, Date, Math, JSON, isFinite, Number, Set };
    ctx.window = ctx;
    if (demo) ctx.MARSVET_DEMO_SIMULATED_TEAM = true;
    ctx.i18nT = (k, f) => f;
    withMV(vm.createContext(ctx));
    vm.runInContext('globalThis.__c = {' + ['_demoRunCounts', '_completionTileMetrics', '_hadCompanyThisRun', '_safeTeamDrafts',
        '_renderClosingLine', 'getText'].map((n) => methodSource(APP, n)).join(',\n') + '};', ctx);
    const app = Object.assign(ctx.__c, {
        currentRole: role, currentLanguage: 'en', _isDesignatedWriter: () => true,
        _getEffectiveRoles() { return [this.currentRole]; }, _readCasesTileSnapshot: () => null,
        currentScenario: { name: { en: 'The Ministry of Augmentation' }, locations: [{}, {}] },
    });
    return { app, ctx, msg };
}

// What the demo store held after p3's run: the visitor (S001) shared at both
// stations, the three simulated teammates at both, two reports, one decision
// answered by the simulated Recorder on the visitor's suggestion.
const SHARES = [0, 1].map((loc) => ({ teamId: 'T001', scenarioId: 'week0-ministry-01', locationIndex: loc, shares: {
    navigator: { by: 'S001' }, narrator: { by: 'demo-student-a' }, recorder: { by: 'demo-student-b' }, critic: { by: 'demo-student-c' } } }));
const DRAFTS = [
    { submitted: true, submittedByRole: 'navigator', integrationScore: 0.21, role: 'recorder' },
    { submitted: true, submittedByRole: 'navigator', integrationScore: 0.37, role: 'recorder' },
];
const DECISIONS = [{ decisionId: 'dp1', suggestions: { navigator: 'b' }, optionId: 'b', submittedByRole: 'recorder', demoSimulated: true }];
// The device's own counters after an AR-view round trip (a page load).
const LOCAL = { summary: { interdependenceScore: 30, integrationScore: 21, totalSharingEvents: 1, totalContributions: 0 } };

test('Scenario Complete counts the simulated team and the run’s own records, in the demo only', () => {
    const d = completion({ demo: true });
    const run = d.app._demoRunCounts(SHARES, DRAFTS, DECISIONS);
    assert.deepEqual({ ...run }, { youShared: 2, teammateShares: 6, contributions: 5 },
        'two shares, six by the teammates; 2 shares + 2 reports + 1 decision');
    const tiles = d.app._completionTileMetrics(LOCAL, { drafts: DRAFTS, participantRoles: ['navigator', 'recorder'], demoRun: run });
    assert.equal(tiles.soloRun, false, 'not "You worked on the scenario on your own"');
    assert.equal(tiles.sharingEvents, 2, 'not 1: the shares the visitor made');
    assert.equal(tiles.contributions, 5, 'not 0');
    assert.equal(tiles.integration, 29, 'the reports’ average, (21 + 37) / 2');

    // A lone student in class keeps the honest "on your own" card and the
    // device's own counts: nothing here reads the demo's records.
    const c = completion({ demo: false });
    const lone = c.app._completionTileMetrics(LOCAL, { drafts: DRAFTS, participantRoles: ['navigator'], demoRun: run });
    assert.equal(lone.soloRun, true);
    assert.equal(lone.sharingEvents, 1);
    assert.equal(lone.contributions, 0);
});

test('the closing line gives each station’s report score instead of "Great work" (every class since the report-form work)', () => {
    const d = completion({ demo: true });
    d.app._renderClosingLine({ drafts: [DRAFTS[0], null] });
    assert.equal(d.msg.textContent, 'You completed "The Ministry of Augmentation". Report scores: Station 1: 21% · Station 2: –.');
    d.app._renderClosingLine({ drafts: DRAFTS });
    assert.equal(d.msg.textContent, 'You completed "The Ministry of Augmentation". Report scores: Station 1: 21% · Station 2: 37%.');
    // Wired: the plain line at once, the scores with the summary; no
    // "Great work, {team}!" whatever the scores, in any class.
    const show = methodSource(APP, 'async showCompletion');
    assert.match(show, /this\._renderClosingLine\(null\)/);
    assert.match(methodSource(APP, '_renderCompletionSummary'), /this\._renderClosingLine\(teamTruth\);/);
    assert.ok(!/comp\.greatWork/.test(APP), 'the "Great work, {team}!" line is gone');
});

test('the team card lists the visitor and the three simulated teammates, in the demo only; the shares are read only there', async () => {
    const stamp = (demo) => {
        let opts = null;
        const { doc, el } = miniDom();
        const content = el(); content.querySelector = () => null;
        content.insertBefore = (c) => c;
        doc._query['#completion-screen .completion-content'] = content;
        const ctx = { window: {}, document: doc, console, Math, Date };
        ctx.window = ctx;
        if (demo) ctx.MARSVET_DEMO_SIMULATED_TEAM = true;
        ctx.i18nT = (k, f) => f;
        ctx.MarsStates = { showCompletionScreen: (host, o) => { opts = o; } };
        withMV(vm.createContext(ctx));
        vm.runInContext('globalThis.__s = {' + ['_renderCompletionStamp', 'getText'].map((n) => methodSource(APP, n)).join(',\n') + '};', ctx);
        Object.assign(ctx.__s, {
            currentRole: 'narrator', currentLanguage: 'en', studentId: 'stu_S001', _roleClaims: { narrator: 'stu_S001' },
            _getEffectiveRoles() { return ['narrator']; },
            currentScenario: { name: { en: 'X' }, locations: [{ name: { en: 'A' } }] },
        }).__proto__ = null;
        ctx.__s._renderCompletionStamp();
        return [...opts.roles].map((r) => r.role + ':' + r.studentLabel);
    };
    assert.deepEqual(stamp(true), ['navigator:simulated', 'narrator:You', 'recorder:simulated', 'critic:simulated']);
    assert.deepEqual(stamp(false), ['narrator:S001'], 'a class: the claims, as before');

    // The completion fetch reads the station share records in the demo only.
    const fetchTruth = async (demo) => {
        const asked = [];
        const query = (name) => {
            const q = { where: () => q, get: () => Promise.resolve({ docs: name === 'teamShares' ? SHARES.map((s) => ({ data: () => s })) : [] }) };
            return q;
        };
        const db = { collection: (name) => { asked.push(name); return Object.assign(query(name), { doc: () => ({ get: () => Promise.resolve({ exists: false }) }) }); } };
        const ctx = { window: {}, console, Promise, setTimeout, Number, Date, Map };
        ctx.window = ctx;
        if (demo) ctx.MARSVET_DEMO_SIMULATED_TEAM = true;
        withMV(vm.createContext(ctx));
        vm.runInContext('globalThis.__f = {' + ['async _fetchTeamCompletionTruth', '_demoRunCounts'].map((n) => methodSource(APP, n)).join(',\n') + '};', ctx);
        const app = Object.assign(ctx.__f, {
            teamId: 'T001', currentRole: 'navigator', currentScenario: { id: 'week0-ministry-01', locations: [{}, {}] },
            _getDb: () => db, _teamChannelKey: () => 'T001', _getEffectiveRoles: () => ['navigator'],
            _isScoredTeamDecision: () => true, _isOptimalTeamDecision: () => true,
        });
        const truth = await app._fetchTeamCompletionTruth();
        return { asked, truth };
    };
    const inDemo = await fetchTruth(true);
    assert.ok(inDemo.asked.includes('teamShares'));
    assert.equal(inDemo.truth.demoRun.youShared, 2);
    const inClass = await fetchTruth(false);
    assert.ok(!inClass.asked.includes('teamShares'), 'a class reads nothing more');
    assert.equal(inClass.truth.demoRun, undefined);
});

test('the simulated teammates’ shares count in the visitor’s teamwork score, through the deduped tracker, in the demo only', () => {
    const tracked = [];
    const run = (demo, shares) => {
        tracked.length = 0;
        const ctx = { window: {} };
        ctx.window = ctx;
        if (demo) ctx.MARSVET_DEMO_SIMULATED_TEAM = true;
        ctx.CASES = { trackInfoSharing: (...a) => tracked.push(a) };
        withMV(vm.createContext(ctx));
        vm.runInContext('globalThis.__t = {' + methodSource(APP, '_trackDemoTeammateShares') + '};', ctx);
        Object.assign(ctx.__t, { casesEnabled: true, currentRole: 'navigator', currentLocationIndex: 1, _getEffectiveRoles: () => ['navigator'] });
        ctx.__t._trackDemoTeammateShares(shares);
        return tracked.map((a) => a[0] + '@' + a[3]);
    };
    const shares = { navigator: { by: 'S001' }, narrator: { by: 'demo-student-a', method: 'described_it' }, critic: { by: 'S009' } };
    assert.deepEqual(run(true, shares), ['narrator@1'], 'a simulated teammate only: never the visitor’s own, never a real device’s');
    assert.deepEqual(run(false, shares), [], 'a class: each device tracks its own share, as before');
    assert.match(methodSource(APP, '_applyRemoteTeamShares'), /this\._trackDemoTeammateShares\(shares\);/);
});

// ---------------------------------------------------------------------------
// 5. The progress page and its leaderboard are an example, said so.
// ---------------------------------------------------------------------------

test('the demo leaderboard is an example class: a sample team is "(You)" only under the student’s own name, and the note says so', () => {
    const ctx = {
        window: {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    ctx.window.localStorage = ctx.localStorage;
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/leaderboard-system.js'), ctx);
    vm.runInContext(read('ar-app/js/leaderboard-ui.js'), ctx);
    const UI = ctx.window.LeaderboardUI;
    const team = { teamName: 'Frost Force', compositeScore: 60, progressDelta: 7, sessionCount: 3, rank: 3, breakdown: {} };
    const data = { currentTeam: team, adjacentTeams: [{ displayName: 'Team Alpha', rank: 2, compositeScore: 61 }], totalTeams: 8, visibleRange: { start: 2, end: 4 } };
    // The demo: a sample team the student is not on is never "(You)".
    const sample = UI._buildStudentView(data, [], { showLeaderboard: true }, { showAchievements: false, sampleOnly: true, ownTeamName: 'Team Demo' });
    assert.doesNotMatch(sample, /\(You\)/);
    assert.match(sample, /Class standings/);
    // A sample that holds the student's own team still marks it.
    const own = { ...data, currentTeam: { ...team, teamName: 'Team Demo' } };
    assert.match(UI._buildStudentView(own, [], { showLeaderboard: true }, { showAchievements: false, sampleOnly: true, ownTeamName: 'Team Demo' }),
        /Team Demo \(You\)/);
    // A real student's own team, as before.
    const real = UI._buildStudentView(data, [], { showLeaderboard: true }, { showAchievements: false });
    assert.match(real, /Frost Force \(You\)/);
    assert.match(real, /Your Standing/);
    // Only sample data is "sample": the flag comes from the demo switch.
    const render = read('ar-app/js/leaderboard-ui.js');
    assert.match(render, /const viewOptions = demoModeEnabled\s*\? Object\.assign\(\{\}, options, \{ sampleOnly: true, ownTeamName: options\.teamId \|\| window\.app\?\.teamName \|\| null \}\)\s*: options;/);
    assert.match(render, /this\._buildStudentView\(leaderboardData, achievements, prefs, viewOptions\)/);
    assert.match(I18N, /'leaderboard\.demo\.note':\s*\{ en: 'Example of a class leaderboard: the numbers are sample data, not from your run\.', el: '[^']+' \}/);
});

test('the progress page says, under its numbers, that they are a sample, in the demo only', () => {
    assert.match(PROG, /<p id="progress-demo-note" hidden data-i18n="progress\.demo\.sampleNote"/);
    const demoBranch = PROG.slice(PROG.indexOf('if (isProgressDemoMode()) {\n                const seed = buildProgressDemoData();'));
    assert.match(demoBranch.slice(0, 900), /const demoNote = document\.getElementById\('progress-demo-note'\);\s*if \(demoNote\) demoNote\.hidden = false;/);
    assert.equal((PROG.match(/progress-demo-note/g) || []).length, 2, 'unhidden in one place, the demo branch');
});

// ---------------------------------------------------------------------------
// 7. A sent report ends the station's phase notices: in the demo here, and
//    since the report-form work in every class.
// ---------------------------------------------------------------------------

test('once the station’s report is sent the demo shows no phase notice (nor, since the report-form work, a class)', () => {
    const notice = (demo, sent) => {
        const ctx = { window: {} };
        ctx.window = ctx;
        if (demo) ctx.MARSVET_DEMO_SIMULATED_TEAM = true;
        ctx.i18nT = (k, f) => f;
        withMV(vm.createContext(ctx));
        vm.runInContext('globalThis.__p = {' + ['_phaseNoticeText', '_reportSentHere', '_writingSubmitKey', '_writingSubmitKeyFor', 'getText']
            .map((n) => methodSource(APP, n)).join(',\n') + '};', ctx);
        const app = Object.assign(ctx.__p, {
            currentLanguage: 'en', currentLocationIndex: 0, _revisionReadOnly: () => false, _writingScreenIsUp: () => false,
            currentScenario: { id: 'hvac-refrigeration-01', phases: [{ id: 'discovery', name: { en: 'Individual Discovery' } },
                { id: 'sharing', name: { en: 'Collaborative Sharing' } }, { id: 'output', name: { en: 'Writing' } }] },
            _submittedLocations: new Set(sent ? ['hvac-refrigeration-01:0'] : []),
        });
        return app._phaseNoticeText('warning', { phaseId: 'discovery', scenarioId: 'hvac-refrigeration-01', locationIndex: 0, remainingSec: 25 });
    };
    assert.equal(notice(true, true), '', 'the demo, report sent: none');
    assert.match(notice(true, false), /^About 25 seconds left in Individual Discovery\. Next: Collaborative Sharing\./, 'the demo, before the report');
    assert.equal(notice(false, true), '', 'a class, report sent: none either');
    // A notice already up goes with the report.
    assert.match(APP, /this\._submittedLocations\.add\(submitKey\);\s*(\/\/[^\n]*\n\s*)*if \(typeof this\._reportSentHere === 'function' && this\._reportSentHere\(\)\) this\._hidePhaseNotice\(\);/);
});

// ---------------------------------------------------------------------------
// The new words, in both languages, in the tables the screens use.
// ---------------------------------------------------------------------------

test('every new student-facing text has its Greek, in the table its screen reads', () => {
    for (const k of ['writing.demoNote', 'writing.demoTeamShared', 'writing.toldTicks', 'decision.you', 'decision.discussHold', 'decision.demoRecorderConfirmed',
        'comp.closing', 'completion.demoSimulated', 'progress.demo.sampleNote', 'leaderboard.demo.note']) {
        const at = I18N.indexOf(`'${k}':`);
        assert.notEqual(at, -1, k);
        const line = I18N.slice(at, I18N.indexOf('},', at));
        assert.match(line, /en: '[^']+'/, k + ' English');
        assert.match(line, /el: '[^']*[Ͱ-Ͽ][^']*'/, k + ' Greek');
    }
    for (const k of ['{opt}', '{scenario}', '{scores}']) {
        const keyed = { '{opt}': 'decision.demoRecorderConfirmed', '{scenario}': 'comp.closing', '{scores}': 'comp.closing' }[k];
        const at = I18N.indexOf(`'${keyed}':`);
        const entry = I18N.slice(at, I18N.indexOf('},', at));
        assert.equal(entry.split(k).length - 1, 2, `${keyed} keeps ${k} in both languages`);
    }
});
