/**
 * The passive phase timer warns, and never blocks.
 *
 * Manuscript: "the earlier boundaries are tracked by a passive timer that
 * warns without blocking, in keeping with the Universal Design for Learning
 * principle of adjustable timing", and "the phase timer never blocks a
 * learner".
 *
 * js/phase-timer.js dispatched `phasetimer:phase-warning` 30 s before each
 * suggested boundary (and logged it to LA), but nothing listened: no student
 * ever saw a warning. app.js now arms listeners (App._armPhaseNotices) that
 * show ONE dismissable status line, #phase-notice:
 *
 *   - warning, before the discovery and sharing boundaries:
 *       "About 30 seconds left in Individual Discovery. Next: Collaborative
 *        Sharing. Move on when your team is ready."
 *   - "now", as the sharing and output phases open (not on arrival, and not
 *     over the writing screen, whose own countdown owns that phase);
 *   - nothing for the output phase's warning: WritingTaskTimer owns that
 *     boundary and warns against the writing deadline itself;
 *   - nothing in read-only revision, and nothing from a station the
 *     student has left.
 *
 * Executed for real: the extracted App methods and the REAL PhaseTimer run in
 * one node:vm realm with a fake clock, a small DOM and the real login-i18n
 * table, and the assertions read the rendered notice.
 *
 * Fails against the unmodified tree: 12 of 12.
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
const PHASE = read('ar-app/js/phase-timer.js');
const CSS = read('ar-app/app-styles.css');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function methodSource(name) {
    const start = APP.indexOf('\n    ' + name + '(');
    assert.notEqual(start, -1, `${name} must exist on App`);
    let i = APP.indexOf('{', start);
    let depth = 0, inStr = null;
    for (; i < APP.length; i++) {
        const c = APP[i], n = APP[i + 1];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { i = APP.indexOf('\n', i); continue; }
        if (c === '/' && n === '*') { i = APP.indexOf('*/', i) + 1; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return APP.slice(start + 5, i + 1); }
    }
    assert.fail(`unbalanced braces extracting ${name}`);
}

/** The real login-i18n table (the student tier's catalogue). */
function loginMap() {
    const doc = {
        readyState: 'complete', documentElement: {}, title: '',
        querySelector: () => null, querySelectorAll: () => [],
        addEventListener() {}, dispatchEvent() {},
    };
    const ctx = {
        window: { document: doc, addEventListener() {} }, document: doc, console,
        localStorage: { getItem: () => null, setItem() {} },
        CustomEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i); } },
    };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/js/login-i18n.js')}\nthis.__map = window.LoginI18n.map;`, ctx);
    return ctx.__map;
}
const MAP = loginMap();

/** The HVAC-01 scenario as shipped: its phases carry the bilingual names. */
function hvac01() {
    const ctx = { console: { log() {}, warn() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js']) vm.runInContext(read('ar-app/' + f), ctx);
    return ctx.window.SCENARIOS_DATA['hvac-refrigeration'].scenarios.find((s) => s.id === 'hvac-refrigeration-01');
}
const SCENARIO = hvac01();

// ---------------------------------------------------------------------------
// A DOM small enough to read and real enough to trust.
// ---------------------------------------------------------------------------
function makeDom() {
    const doc = { activeElement: null, listeners: {} };
    function node(tag) {
        const attrs = new Map();
        const ls = {};
        const n = {
            tagName: String(tag).toUpperCase(), id: '', className: '', hidden: false,
            type: '', children: [], parentNode: null, _text: '',
            get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
            set textContent(v) { this._text = String(v); this.children = []; },
            setAttribute(k, v) { attrs.set(k, String(v)); },
            getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
            hasAttribute(k) { return attrs.has(k); },
            appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
            addEventListener(t, fn) { (ls[t] = ls[t] || []).push(fn); },
            click() { (ls.click || []).forEach((fn) => fn({ type: 'click', target: n })); },
            focus() { doc.activeElement = n; },
            classList: {
                contains: (c) => n.className.split(/\s+/).includes(c),
                add: (c) => { if (!n.classList.contains(c)) n.className = (n.className + ' ' + c).trim(); },
                remove: (c) => { n.className = n.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
            },
            querySelector(sel) {
                // ':scope > [role="banner"], :scope > .screen-topbar': a child
                // that is the screen's header row (the one compound selector
                // the app asks of a screen here).
                if (sel.startsWith(':scope >')) {
                    return n.children.find((c) => c.getAttribute('role') === 'banner'
                        || c.className.split(/\s+/).includes('screen-topbar')) || null;
                }
                const cls = sel.replace(/^\./, '');
                const walk = (x) => {
                    for (const c of x.children) {
                        if (c.className.split(/\s+/).includes(cls)) return c;
                        const r = walk(c); if (r) return r;
                    }
                    return null;
                };
                return walk(n);
            },
            get nextElementSibling() {
                const p = this.parentNode; if (!p) return null;
                return p.children[p.children.indexOf(this) + 1] || null;
            },
            get firstElementChild() { return this.children[0] || null; },
            get firstChild() { return this.children[0] || null; },
            insertBefore(c, ref) {
                if (c.parentNode) c.parentNode.children = c.parentNode.children.filter((x) => x !== c);
                c.parentNode = this;
                const at = ref ? this.children.indexOf(ref) : -1;
                if (at === -1) this.children.push(c); else this.children.splice(at, 0, c);
                return c;
            },
            insertAdjacentElement(where, c) {
                assert.equal(where, 'afterend');
                const p = this.parentNode;
                if (c.parentNode) c.parentNode.children = c.parentNode.children.filter((x) => x !== c);
                c.parentNode = p;
                p.children.splice(p.children.indexOf(this) + 1, 0, c);
                return c;
            },
        };
        return n;
    }
    doc.body = node('body');
    // The station page as the student has it: the active screen, its header
    // row first, then the page.
    const station = node('section'); station.id = 'ar-screen'; station.className = 'screen active';
    const banner = node('div'); banner.className = 'ar-header'; banner.setAttribute('role', 'banner');
    const page = node('div'); page.className = 'bv3-page';
    station.appendChild(banner); station.appendChild(page);
    doc.body.appendChild(station);
    doc.querySelector = (sel) => {
        assert.equal(sel, '.screen.active');
        const walk = (x) => { for (const c of x.children) { if (c.classList.contains('screen') && c.classList.contains('active')) return c; const r = walk(c); if (r) return r; } return null; };
        return walk(doc.body);
    };
    const writing = node('section'); writing.id = 'writing-screen'; writing.className = 'screen'; doc.body.appendChild(writing);
    doc.createElement = node;
    doc.getElementById = (id) => {
        const walk = (x) => { for (const c of x.children) { if (c.id === id) return c; const r = walk(c); if (r) return r; } return null; };
        return walk(doc.body);
    };
    doc.addEventListener = (t, fn) => { (doc.listeners[t] = doc.listeners[t] || []).push(fn); };
    doc.dispatchEvent = (e) => { (doc.listeners[e.type] || []).forEach((fn) => fn(e)); };
    return { doc, writing, station, banner };
}

function world({ revision = false } = {}) {
    const { doc, writing, station, banner } = makeDom();
    let clock = Date.UTC(2026, 9, 30, 9, 0, 0);
    const intervals = [];
    const timeouts = [];
    const wl = {};
    const blocked = [];
    let lang = 'en';
    const win = {
        addEventListener: (t, fn) => { (wl[t] = wl[t] || []).push(fn); },
        dispatchEvent: (e) => { (wl[e.type] || []).forEach((fn) => fn(e)); return true; },
        i18nT: (key, fallback) => (MAP[key] ? (MAP[key][lang] ?? MAP[key].en) : fallback),
        mvAlert: () => blocked.push('mvAlert'),
        mvConfirm: () => blocked.push('mvConfirm'),
        alert: () => blocked.push('alert'),
    };
    const ctx = {
        window: win, document: doc, console: { log() {}, warn() {} },
        CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
        Date: { now: () => clock },
        setInterval: (fn) => { intervals.push(fn); return intervals.length; },
        clearInterval: () => {},
        setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
        clearTimeout: (h) => { if (timeouts[h - 1]) timeouts[h - 1].cleared = true; },
        Math, Number, String, Array, Object, JSON,
    };
    vm.createContext(ctx);
    vm.runInContext(PHASE, ctx);
    const methods = ['getText', '_revisionReadOnly', '_writingScreenIsUp', '_armPhaseNotices',
        '_onPhaseNoticeEvent', '_phaseNoticeText', '_showPhaseNotice', '_placePhaseNotice',
        '_labelPhaseNoticeClose', '_hidePhaseNotice'].map(methodSource).join('\n');
    vm.runInContext('var App = class { ' + methods + ' }; var app = new App();', ctx);
    const app = ctx.app;
    app.currentScenario = SCENARIO;
    app.currentLocationIndex = 0;
    app.currentLanguage = 'en';
    app._revisionMode = revision;
    app.showScreen = () => blocked.push('showScreen');
    const PT = win.PhaseTimer;
    const realPause = PT.pause.bind(PT);
    PT.pause = () => { blocked.push('PhaseTimer.pause'); realPause(); };
    app._armPhaseNotices();
    return {
        app, doc, writing, station, banner, PT, blocked, timeouts,
        at: (sec) => { clock = Date.UTC(2026, 9, 30, 9, 0, 0) + sec * 1000; PT._tick(); },
        notice: () => doc.getElementById('phase-notice'),
        text: () => { const b = doc.getElementById('phase-notice'); return b && !b.hidden ? b.querySelector('.phase-notice-text').textContent : ''; },
        setLang: (l) => { lang = l; app.currentLanguage = l; doc.dispatchEvent({ type: 'marsvet-language-changed', detail: { lang: l } }); },
    };
}

test('arrival shows nothing; 30 s before the discovery boundary a warning appears', () => {
    const w = world();
    w.PT.startLocation(SCENARIO.id, 0, SCENARIO.phases);
    assert.equal(w.notice(), null, 'arriving at the station is not a phase notice');
    w.at(200);
    assert.equal(w.notice(), null, 'nothing before the warning window');
    w.at(210);                                 // 4:00 - 0:30
    assert.match(w.text(), /^About 30 seconds left in Individual Discovery\. Next: Collaborative Sharing\. Move on when your team is ready\.$/);
});

test('the notice is a polite status line with a dismiss button, never a dialog', () => {
    const w = world();
    w.PT.startLocation(SCENARIO.id, 0, SCENARIO.phases);
    w.at(212);
    const box = w.notice();
    assert.ok(box && !box.hidden);
    const msg = box.querySelector('.phase-notice-text');
    assert.equal(msg.getAttribute('role'), 'status');
    assert.equal(msg.getAttribute('aria-live'), 'polite');
    assert.notEqual(box.getAttribute('role'), 'dialog');
    assert.notEqual(box.getAttribute('role'), 'alertdialog');
    assert.equal(box.getAttribute('aria-modal'), null);
    const close = box.querySelector('.phase-notice-close');
    assert.equal(close.tagName, 'BUTTON');
    assert.equal(close.type, 'button');
    assert.equal(close.getAttribute('aria-label'), 'Dismiss the timing notice');
    assert.equal(w.doc.activeElement, null, 'the notice never takes focus');
    close.click();
    assert.equal(box.hidden, true, 'dismissed');
    assert.equal(w.text(), '');
});

test('nothing blocks: no modal, no screen change, no pause, the station keeps running', () => {
    const w = world();
    w.PT.startLocation(SCENARIO.id, 0, SCENARIO.phases);
    for (let s = 0; s <= 20 * 60; s += 5) w.at(s);
    assert.deepEqual(w.blocked, [], 'no alert / confirm / showScreen / pause');
    assert.equal(w.PT.isActive(), true);
    assert.equal(w.PT.getCurrentPhase().phaseId, 'output', 'the passive timer walked every phase on its own');
});

test('the next phase opening replaces the warning with a short "now" line that fades', () => {
    const w = world();
    w.PT.startLocation(SCENARIO.id, 0, SCENARIO.phases);
    w.at(210);
    w.at(240);                                 // discovery -> sharing
    assert.equal(w.text(), 'Now: Collaborative Sharing, about 11 min. The timing is a guide, not a lock.');
    const fade = w.timeouts.filter((t) => !t.cleared && t.ms === 10000);
    assert.equal(fade.length, 1, 'the "now" line hides itself after 10 s');
    fade[0].fn();
    assert.equal(w.text(), '');
});

test('the sharing boundary warns too; the output phase is left to the writing timer', () => {
    const w = world();
    w.PT.startLocation(SCENARIO.id, 0, SCENARIO.phases);
    w.at(240);
    w.at(15 * 60 - 25);                        // 14:35, inside the sharing warning window
    assert.match(w.text(), /^About 25 seconds left in Collaborative Sharing\. Next: Integrated Output\./);
    w.at(15 * 60);
    assert.match(w.text(), /^Now: Integrated Output, about 5 min\./);
    w.notice().querySelector('.phase-notice-close').click();
    w.at(20 * 60 - 20);                        // the output phase's own warning window
    assert.equal(w.text(), '', 'no passive warning for the boundary the writing deadline owns');
});

test('over the writing screen, the output phase opens silently', () => {
    const w = world();
    w.writing.classList.add('active');
    w.PT.startLocation(SCENARIO.id, 0, SCENARIO.phases);
    w.at(240);
    assert.match(w.text(), /^Now: Collaborative Sharing/, 'earlier phases still announce');
    w.notice().querySelector('.phase-notice-close').click();
    w.at(15 * 60);
    assert.equal(w.text(), '', 'the writing countdown already owns the screen');
});

test('read-only revision is untimed: no notices at all', () => {
    const w = world({ revision: true });
    w.PT.startLocation(SCENARIO.id, 0, SCENARIO.phases);
    for (let s = 0; s <= 20 * 60; s += 5) w.at(s);
    assert.equal(w.notice(), null);
});

test('an event from a station the student has left shows nothing', () => {
    const w = world();
    w.app._onPhaseNoticeEvent('warning', { scenarioId: SCENARIO.id, locationIndex: 1, phaseId: 'discovery', phaseIndex: 0, remainingSec: 30 });
    w.app._onPhaseNoticeEvent('warning', { scenarioId: 'tourism-01', locationIndex: 0, phaseId: 'discovery', phaseIndex: 0, remainingSec: 30 });
    assert.equal(w.notice(), null);
});

test('the station ending clears a leftover warning', () => {
    const w = world();
    w.PT.startLocation(SCENARIO.id, 0, SCENARIO.phases);
    w.at(210);
    assert.ok(w.text());
    w.PT.endLocation();
    assert.equal(w.text(), '');
});

test('bilingual: the Greek student reads the Greek phase names, and EN/EL re-words a visible notice', () => {
    const w = world();
    w.PT.startLocation(SCENARIO.id, 0, SCENARIO.phases);
    w.at(210);
    w.setLang('el');
    const el = w.text();
    assert.match(el, /Απομένουν περίπου 30 δευτερόλεπτα/);
    assert.match(el, /«Ατομική Εξερεύνηση»/, 'the scenario’s own Greek phase name');
    assert.match(el, /«Συνεργατική Ανταλλαγή»/);
    assert.equal(w.notice().querySelector('.phase-notice-close').getAttribute('aria-label'),
        'Απόκρυψη της ειδοποίησης χρόνου');
});

test('the keys sit in the student table with both languages and the same placeholders', () => {
    for (const key of ['phaseTimer.warning', 'phaseTimer.enter', 'phaseTimer.dismiss']) {
        assert.ok(MAP[key], `${key} is defined in login-i18n.js`);
        assert.ok(MAP[key].en && MAP[key].el, `${key} has en and el`);
        const ph = (s) => (s.match(/\{[a-z]+\}/g) || []).sort().join(',');
        assert.equal(ph(MAP[key].el), ph(MAP[key].en), `${key}: the Greek keeps every placeholder`);
    }
});

test('App.init arms the listeners, and the notice CSS is a line in the page, not a modal or a float', () => {
    const init = code(methodSource('init'));
    assert.match(init, /this\._armPhaseNotices\(\);/);
    const rule = CSS.match(/\.phase-notice \{[^}]*\}/);
    assert.ok(rule, '.phase-notice is styled in app-styles.css');
    // One layer at a time (the owner's phone test of 8 Dec 2026): it floated
    // at the screen's foot over the page; it now stands in the page.
    assert.doesNotMatch(rule[0], /position: (fixed|sticky|absolute)/);
    assert.doesNotMatch(rule[0], /z-index|transform/);
    assert.doesNotMatch(rule[0], /inset: 0|width: 100vw|height: 100vh/, 'no full-screen backdrop');
    assert.match(CSS, /\.phase-notice\[hidden\] \{ display: none; \}/);
    assert.match(CSS, /\.phase-notice-text \{ flex: 1 1 auto; min-width: 0; text-align: justify; \}/, 'running text, justified');
});

test('the notice stands in the page right under the station header, and goes with the screen', () => {
    const w = world();
    w.PT.startLocation(SCENARIO.id, 0, SCENARIO.phases);
    w.at(210);
    const box = w.notice();
    assert.ok(box && !box.hidden);
    assert.equal(box.parentNode, w.station, 'in the active screen, not loose in <body>');
    assert.equal(w.banner.nextElementSibling, box, 'right after its header row');
    // The student opens the writing page: a later notice stands there, once.
    w.station.classList.remove('active');
    const head = w.doc.createElement('div'); head.setAttribute('role', 'banner');
    w.writing.appendChild(head);
    w.writing.classList.add('active');
    w.app._showPhaseNotice('Now: Collaborative Sharing, about 3 min.', 0);
    assert.equal(box.parentNode, w.writing);
    assert.equal(head.nextElementSibling, box);
    assert.equal(w.station.children.includes(box), false, 'moved, not copied');
    const all = [];
    const walk = (x) => { for (const c of x.children) { if (c.id === 'phase-notice') all.push(c); walk(c); } };
    walk(w.doc.body);
    assert.equal(all.length, 1, 'one notice');
});
