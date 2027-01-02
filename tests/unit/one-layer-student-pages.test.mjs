/**
 * Nothing stands over the student app's pages.
 *
 * The design rule is "not overlapping layers of sub-windows". The AR view is pinned
 * in one-layer-under-scene.test.mjs and the station and writing pages' nudge and
 * teacher's hint in nudges-are-announced.test.mjs; this file pins what stands over
 * the student pages at 390 px (the browser check is
 * tests/e2e/one-layer-pages.spec.mjs):
 *
 *  1. Every screen a student reaches mounts the «ΕΛ | EN» switch in its own slot,
 *     in the page: in its header (station, writing, scenario list) or in a top row
 *     (Team Setup, with the profile button; the waiting room; the end of a
 *     scenario; the consent form). Fixed in the corners, the switch would stand
 *     over the scenario list's first Play, and the profile button over the logo.
 *  2. The "Response sent · undo" strips stand in the page: after the Submit bar on
 *     the writing page, else under the screen's header (run here in a small DOM).
 *  3. The class banner and the progress page's tabs do not stick to the top of the
 *     screen.
 *  4. A notice that comes or goes above what a student reads leaves it where it
 *     is: Chrome and Firefox anchor the scroll themselves, and window.mvKeepView
 *     does it where the browser does not (Safari).
 *
 * The Submit bar and the phase notice are pinned beside their neighbours:
 * report-form-every-class.test.mjs and phase-notices.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource, withMV } from './source.mjs';

const read = (rel) => repoSource(rel);
const INDEX = read('ar-app/index.html');
const CSS = read('ar-app/app-styles.css');
const MS = read('ar-app/js/ms-states.js');

/** One screen's markup, from its opening tag to the next screen's. */
function screen(id) {
    const at = INDEX.search(new RegExp(`<div id="${id}" class="screen( active)?">`));
    assert.notEqual(at, -1, id);
    const re = /<div id="[a-z-]+" class="screen( active)?">/g;
    re.lastIndex = at + 10;
    const next = re.exec(INDEX);
    return INDEX.slice(at, next ? next.index : undefined);
}

/** The body of the first rule for a selector. */
function rule(css, sel) {
    const at = css.indexOf(sel + ' {');
    assert.notEqual(at, -1, sel);
    return css.slice(at, css.indexOf('}', at));
}

test('1. every screen a student reaches mounts the language switch in the page', () => {
    const ids = [...INDEX.matchAll(/<div id="([a-z-]+-screen)" class="screen( active)?">/g)].map((m) => m[1]);
    assert.ok(ids.length >= 8, 'the screens are found');
    // The camera screen is unreachable: nothing calls showScreen on it
    // (its own comment in index.html), and it keeps its own markup.
    for (const id of ids.filter((x) => x !== 'ar-camera-screen')) {
        assert.match(screen(id), /class="lang-toggle-slot"/, id + ' has a slot');
        assert.doesNotMatch(screen(id), /class="lang-toggle-slot" style="position/, id + ': the slot is not positioned over the page');
    }
    // Team Setup: one top row, the profile button left and the switch right.
    const landing = screen('landing-screen');
    assert.match(landing, /<div class="screen-topbar">\s*<button id="landing-me-btn"[\s\S]*?<\/button>\s*<div class="lang-toggle-slot"><\/div>\s*<\/div>/);
    for (const id of ['waiting-room-screen', 'completion-screen', 'consent-screen']) {
        assert.match(screen(id), /<div class="screen-topbar"><div class="lang-toggle-slot"><\/div><\/div>/, id);
    }
    // The scenario list's header mounts it beside its own buttons.
    assert.match(screen('scenario-screen'), /<div class="header header--has-lang" role="banner">/);
    assert.match(screen('scenario-screen'), /id="me-btn"[^\n]*<\/button>\s*<div class="lang-toggle-slot"><\/div>/);
    // The top row and the profile button are in the page's flow.
    const top = rule(CSS, '.screen-topbar');
    assert.match(top, /display: flex;/);
    assert.doesNotMatch(top, /position:/);
    const me = rule(CSS, '#landing-me-btn');
    assert.doesNotMatch(me, /position: (fixed|sticky|absolute)|z-index/);
    // A slot sheds the switch's own fixed place (the rule every slot uses).
    assert.match(CSS, /\.lang-toggle-slot #language-toggle-btn \{\s*position: static !important;/);
});

/** ms-states.js in a page with one active screen. */
function loadStates(build) {
    function node(tag, props = {}) {
        const n = {
            tagName: tag.toUpperCase(), id: props.id || '', className: props.className || '', children: [],
            parentNode: null, attrs: { ...(props.attrs || {}) }, style: { setProperty() {} },
            innerHTML: '', textContent: '',
            setAttribute(k, v) { n.attrs[k] = String(v); },
            getAttribute(k) { return k in n.attrs ? n.attrs[k] : null; },
            appendChild(c) { c.parentNode = n; n.children.push(c); return c; },
            insertBefore(c, ref) { c.parentNode = n; const i = ref ? n.children.indexOf(ref) : -1; if (i < 0) n.children.push(c); else n.children.splice(i, 0, c); return c; },
            insertAdjacentElement(where, c) { assert.equal(where, 'afterend'); const p = n.parentNode; c.parentNode = p; p.children.splice(p.children.indexOf(n) + 1, 0, c); return c; },
            remove() { if (!n.parentNode) return; n.parentNode.children = n.parentNode.children.filter((x) => x !== n); n.parentNode = null; },
            get firstChild() { return n.children[0] || null; },
            get nextElementSibling() { const p = n.parentNode; return p ? (p.children[p.children.indexOf(n) + 1] || null) : null; },
            querySelector(sel) {
                const all = [];
                const walk = (x, depth) => { for (const c of x.children) { all.push([c, depth]); walk(c, depth + 1); } };
                walk(n, 0);
                if (sel.startsWith('#')) return (all.find(([c]) => c.id === sel.slice(1)) || [null])[0];
                if (sel.startsWith(':scope >')) {
                    return (all.find(([c, d]) => d === 0 && (c.attrs.role === 'banner' || c.className.split(' ').includes('screen-topbar'))) || [null])[0];
                }
                // The strip's own parts: a stub good for listeners.
                return { addEventListener() {}, textContent: '' };
            },
            addEventListener() {},
        };
        return n;
    }
    const body = node('body');
    const doc = {
        body,
        createElement: (t) => node(t),
        querySelector: (sel) => {
            assert.equal(sel, '.screen.active');
            const walk = (x) => { for (const c of x.children) { if (c.className.split(' ').includes('active')) return c; const r = walk(c); if (r) return r; } return null; };
            return walk(body);
        },
        querySelectorAll: () => [],
    };
    build(body, node);
    const win = { LoginI18n: null };
    const ctx = {
        window: win, document: doc, console, performance: { now: () => 0 },
        requestAnimationFrame: () => 0, cancelAnimationFrame() {},
        setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {},
    };
    win.window = win;
    withMV(vm.createContext(ctx));
    vm.runInContext(MS, ctx);
    return { States: win.MarsStates, body };
}

test('2. the undo strips stand in the page: after the Submit bar, else under the header', () => {
    // The writing page: header, form, Submit bar, feedback.
    let bar, feedback, form;
    const w = loadStates((body, node) => {
        const scr = node('div', { id: 'writing-screen', className: 'screen active' });
        scr.appendChild(node('div', { className: 'header', attrs: { role: 'banner' } }));
        const content = scr.appendChild(node('div', { className: 'writing-content' }));
        form = content.appendChild(node('div', { className: 'writing-area' }));
        bar = content.appendChild(node('div', { id: 'writing-actions', className: 'writing-actions' }));
        feedback = content.appendChild(node('div', { id: 'feedback-section' }));
        body.appendChild(scr);
    });
    const mine = w.States.showUndoWindow({ seconds: 30 });
    assert.equal(bar.nextElementSibling, mine, 'the Recorder\'s strip: right after the Submit bar');
    assert.equal(mine.nextElementSibling, feedback, 'ahead of the feedback');
    assert.equal(w.body.children.includes(mine), false, 'not loose in <body>');
    mine.dispose();
    assert.equal(mine.parentNode, null);
    const team = w.States.renderUndoStrip({ role: 'recorder', pendingUntil: Date.now() + 30000 });
    assert.equal(bar.nextElementSibling.className, 'ms-review-undo', 'the team\'s strip: the same place');
    team.dismiss();
    assert.equal(bar.nextElementSibling, feedback, 'and gone again');

    // A teammate on the station page: under the header.
    let banner, page;
    const s = loadStates((body, node) => {
        const scr = node('div', { id: 'ar-screen', className: 'screen active' });
        banner = scr.appendChild(node('div', { className: 'ar-header', attrs: { role: 'banner' } }));
        page = scr.appendChild(node('div', { className: 'bv3-page' }));
        body.appendChild(scr);
    });
    s.States.renderUndoStrip({ role: 'navigator', pendingUntil: Date.now() + 30000 });
    assert.equal(banner.nextElementSibling.className, 'ms-review-undo');
    assert.equal(banner.nextElementSibling.nextElementSibling, page);

    // Neither strip carries a fixed place of its own.
    assert.doesNotMatch(MS, /strip\.style\.cssText = 'position:fixed/);
    const css = rule(CSS, '.ms-review-undo');
    assert.doesNotMatch(css, /position: (fixed|sticky)/);
});

test('3. the class banner and the progress page\'s tabs stay in the page', () => {
    const resume = read('ar-app/js/session-resume.js');
    const banner = resume.slice(resume.indexOf('#${BANNER_ID} {'), resume.indexOf('}', resume.indexOf('#${BANNER_ID} {')));
    assert.doesNotMatch(banner, /position: (sticky|fixed)/);
    assert.match(resume, /document\.body\.insertBefore\(banner, document\.body\.firstChild\)/, 'first in the page');
    const progress = read('ar-app/student-progress.html');
    const tabs = rule(progress, '        .tabs');
    assert.doesNotMatch(tabs, /position: (sticky|fixed)/);
});

test('4. a change above the reading place leaves the reading place where it is', () => {
    const UI = read('ar-app/js/ui-dialogs.js');
    const run = ({ anchored, scrollY, shift, field }) => {
        const marks = [];
        let top = 300;
        const mark = { isConnected: true, getBoundingClientRect: () => ({ top }) };
        const win = {
            scrollY, innerWidth: 390, innerHeight: 800, CSS: { supports: (p, v) => anchored && p === 'overflow-anchor' && v === 'auto' },
            scrollBy: (x, y) => marks.push(y),
        };
        const doc = {
            elementFromPoint: () => mark,
            // The blank the student types in, `field` pixels from the top of the view.
            activeElement: field === undefined ? { tagName: 'BODY' } : {
                tagName: 'INPUT', isConnected: true,
                getBoundingClientRect: () => ({ top: field + top - 300, bottom: field + top - 260 }),
            },
            addEventListener() {},
            getElementById: () => null, createElement: () => ({}), head: { appendChild() {} }, body: { appendChild() {} },
        };
        const ctx = { window: win, document: doc, requestAnimationFrame: () => 0, setTimeout: () => 0 };
        withMV(vm.createContext(ctx));
        vm.runInContext(UI, ctx);
        let ran = false;
        const out = win.mvKeepView(() => { ran = true; top += shift; return 'done'; });
        return { ran, out, marks };
    };
    // Safari (no scroll anchoring): a notice 64 px tall put in above.
    let r = run({ anchored: false, scrollY: 800, shift: 64 });
    assert.equal(r.ran, true);
    assert.equal(r.out, 'done');
    assert.deepEqual(r.marks, [64], 'scrolled back by its height');
    // Taken out: the text would rise; the page follows it.
    r = run({ anchored: false, scrollY: 800, shift: -64 });
    assert.deepEqual(r.marks, [-64]);
    // Chrome and Firefox anchor the scroll themselves: no second move.
    r = run({ anchored: true, scrollY: 800, shift: 64 });
    assert.equal(r.ran, true);
    assert.deepEqual(r.marks, []);
    // At the top of the page the change is in sight: nothing to keep.
    r = run({ anchored: false, scrollY: 0, shift: 64 });
    assert.deepEqual(r.marks, []);
    // A field in use is held in every browser, and at the top of the page too.
    for (const anchored of [true, false]) {
        for (const scrollY of [0, 800]) {
            r = run({ anchored, scrollY, shift: 64, field: 500 });
            assert.deepEqual([r.ran, r.out, r.marks], [true, 'done', [64]], `anchored ${anchored}, at ${scrollY}`);
            assert.deepEqual(run({ anchored, scrollY, shift: 0, field: 500 }).marks, [], 'nothing moved, nothing scrolled');
        }
    }
    // One the student has scrolled away from is not: what they read is.
    for (const field of [-200, 900]) {
        assert.deepEqual(run({ anchored: true, scrollY: 800, shift: 64, field }).marks, []);
        assert.deepEqual(run({ anchored: false, scrollY: 800, shift: 64, field }).marks, [64]);
    }
    // Used where notices come and go above the reading place.
    for (const [file, re] of [
        ['ar-app/js/ms-states.js', /function keepView\(change\)/],
        ['ar-app/js/collaboration-ui.js', /keep\(\(\) => nudge\.remove\(\)\)/],
        ['ar-app/app.js', /window\.mvKeepView\(\(\) => \{ box\.hidden = true; \}\)/],
        ['ar-app/app.js', /keep\(\(\) => \{\s*box\.innerHTML = `<p class="wd-tells-lead">/],
        ['ar-app/app.js', /box\.hidden = false;\s*const msg = box\.querySelector\('\.phase-notice-text'\);\s*if \(msg\) msg\.textContent = text;\s*\}\);/],
    ]) assert.match(read(file), re, file);
});
