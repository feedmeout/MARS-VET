/**
 * Printing the set: the two buttons and the browser's own command (Ctrl+P)
 * give the same sheets, and leave the page as it was.
 *
 * The old kit printed through a window of its own. Ctrl+P on the same screen
 * printed the hub around it, each sheet broken over two or three pages: that is
 * how one team's set came out as 23 pages, most of them empty. The sheets now
 * print from the page itself: cmPrintStart() marks everything that is not a
 * sheet of the run, and the marks go when the print window closes.
 *
 * The real functions run here on a stand-in page. What comes out of the printer
 * is checked in a browser (tests/e2e/print-set.spec.mjs), and which sheets
 * belong to which button in tests/unit/print-set-four-sides.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, fn } from './source.mjs';
import { liftConstExpression } from '../../scripts/prescene-sources.mjs';

const HUB = hubSource();

/** As much of an element as printing touches. */
class El {
    constructor(name, children = [], dataset = {}) {
        const names = new Set();
        Object.assign(this, { name, children, dataset, parentElement: null, rects: [{}], textContent: '' });
        this.classList = { add: (c) => names.add(c), remove: (c) => names.delete(c), has: (c) => names.has(c), list: () => [...names].sort() };
        for (const c of children) c.parentElement = this;
    }
    all() { return [this, ...this.children.flatMap((c) => c.all())]; }
    querySelectorAll() { return this.all().filter((e) => e.dataset.cm); }
    getClientRects() { return this.rects; }
    appendChild(c) { this.children.push(c); c.parentElement = this; }
    remove() { this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); }
}

/** The hub's page with a set of one station on it, and the print functions over it. */
function hub({ shown = true, made = true } = {}) {
    const kinds = made ? ['case', 'report', 'cards', 'cards', 'teacher'] : [];
    const sheets = kinds.map((cm, i) => new El('sheet ' + i, [], { cm }));
    const papers = [new El('paper 1', sheets.slice(0, 2)), new El('paper 2', sheets.slice(2, 4)), new El('teacher', sheets.slice(4))];
    const output = new El('output', papers, made ? { title: 'The cooler' } : {});
    output.rects = shown ? [{}] : [];
    const body = new El('body', [new El('header'), new El('main', [new El('menus'), output]), new El('footer')]);
    const head = new El('head');
    const html = new El('html', [head, body]);
    const listeners = {};
    const log = [];
    const document = {
        title: 'Teacher Hub', body, head, documentElement: html,
        getElementById: (id) => (id === 'physical-cards-output' ? output : null), createElement: (tag) => new El(tag),
    };
    const window = {
        addEventListener: (name, f) => { (listeners[name] = listeners[name] || []).push(f); },
        // The browser's print window: the two events, and what stands printed between them.
        print: () => { fire('beforeprint'); log.push(printed()); fire('afterprint'); },
    };
    const fire = (name) => (listeners[name] || []).forEach((f) => f());
    /** What comes out: the sheets with no hidden mark on them or around them. */
    const printed = () => {
        const hidden = (e) => !!e && (e.classList.has('cm-print-hide') || hidden(e.parentElement));
        if (!html.classList.has('cm-printing')) return 'the page as it is';
        return html.all().filter((e) => !e.children.length && !hidden(e) && e !== head && e.name !== 'style').map((e) => e.name).join();
    };
    const api = new Function('document', 'window', 'mvAlert', 'hubT', 'cmPreviewSize', `
        const CM_SUBSETS = ${liftConstExpression(HUB, 'CM_SUBSETS')};
        let cmPrintEnd = null, cmPrintAsked = null;
        ${['cmPrintStart', 'cmListen', 'printPhysicalCards'].map((n) => fn(HUB, n)).join('\n')}
        cmListen();
        return { cmPrintStart, printPhysicalCards, end: () => cmPrintEnd && cmPrintEnd() };`)(document, window, (t) => log.push('alert ' + t), (k) => k, () => {});
    const marks = () => html.all().flatMap((e) => e.classList.list().map((c) => `${e.name} ${c}`));
    return { ...api, document, window, fire, log, printed, marks, output, head };
}

test('each button prints its own sheets, and nothing of the page around them', () => {
    const h = hub();
    h.printPhysicalCards('team');
    h.printPhysicalCards('teacher');
    assert.deepEqual(h.log, ['sheet 0,sheet 1,sheet 2,sheet 3', 'sheet 4']);
});

test('Ctrl+P on the set prints every sheet, as the buttons do', () => {
    const h = hub();
    h.window.print();
    assert.deepEqual(h.log, ['sheet 0,sheet 1,sheet 2,sheet 3,sheet 4']);
    h.cmPrintStart('a typing slip');
    assert.equal(h.printed(), 'sheet 0,sheet 1,sheet 2,sheet 3,sheet 4', 'a run it does not know is the whole set, never an empty one');
});

test('the paper is A4 without margins, the first sheet is marked, and a saved PDF takes the set\'s name', () => {
    const h = hub();
    h.cmPrintStart('teacher');
    assert.deepEqual(h.head.children.map((s) => s.textContent), ['@page { size: A4 portrait; margin: 0; }']);
    assert.deepEqual(h.marks().filter((m) => /cm-print-first/.test(m)), ['sheet 4 cm-print-first'], 'no blank page before it');
    assert.equal(h.document.title, 'MARS-VET · The cooler');
});

test('afterwards the page is as it was: no mark, no paper rule, its own title', () => {
    const h = hub();
    h.printPhysicalCards('team');
    assert.deepEqual([h.marks(), h.head.children.length, h.document.title], [[], 0, 'Teacher Hub']);
    // A browser may announce a print twice before it announces the end.
    h.fire('beforeprint');
    h.fire('beforeprint');
    h.fire('afterprint');
    assert.deepEqual([h.marks(), h.head.children.length, h.document.title], [[], 0, 'Teacher Hub']);
    h.fire('afterprint');
});

test('what a button asked for holds while its print window is open, and not a moment longer', () => {
    const h = hub();
    h.window.print = () => {};                       // a phone: print() returns at once
    h.printPhysicalCards('teacher');
    h.fire('beforeprint');
    assert.equal(h.printed(), 'sheet 4');
    h.fire('afterprint');
    h.fire('beforeprint');                           // the paper is changed in the phone's print window
    assert.equal(h.printed(), 'sheet 4', 'made again: still the teacher\'s page');
    h.fire('afterprint');
    for (const back of ['focus', 'pointerdown', 'keydown']) {
        h.printPhysicalCards('teacher');
        h.fire('afterprint');
        h.fire(back);
        h.fire('beforeprint');
        assert.equal(h.printed(), 'sheet 0,sheet 1,sheet 2,sheet 3,sheet 4', `${back}: the teacher is back on the page, so Ctrl+P is the whole set`);
        h.fire('afterprint');
    }
});

test('with no set, or with the hub on another tab, the page prints as it always did', () => {
    for (const h of [hub({ made: false }), hub({ shown: false })]) {
        h.window.print();
        assert.deepEqual([h.log, h.marks(), h.head.children.length, h.document.title], [['the page as it is'], [], 0, 'Teacher Hub']);
    }
    const none = hub({ made: false });
    none.printPhysicalCards('team');
    assert.deepEqual(none.log, ['alert hub.pm.print.generateFirst'], 'the button says what to do first');
});

test('the marks do what they say, on paper only', () => {
    const css = liftConstExpression(HUB, 'CM_CSS');
    const at = css.indexOf('@media print');
    assert.ok(at > 0, 'the print rules');
    assert.match(css.slice(at), /\.cm-print-hide \{ display: none !important/);
    assert.match(css.slice(at), /\.cm-sheet[^{]*\{[^}]*break-before: page/, 'each sheet starts a page');
    assert.match(css.slice(at), /\.cm-print-first[^{]*\{[^}]*break-before: auto/, 'and the first does not leave an empty one before it');
    assert.doesNotMatch(css.slice(0, at), /cm-print-hide|cm-print-path/, 'on the screen the marks change nothing');
});
