// The dashboard cards keep their accessible names, keyboard controls and focus hand-back.

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const SRC = read('ar-app/teacher-dashboard/dashboard.js');

function extractMethod(name) {
    const m = new RegExp(`\\n    ${name}\\(([^)]*)\\)\\s*\\{`).exec(SRC);
    assert.ok(m, `${name} must exist`);
    const open = SRC.indexOf('{', m.index);
    let depth = 0;
    for (let i = open; i < SRC.length; i++) {
        if (SRC[i] === '{') depth++;
        else if (SRC[i] === '}') {
            depth--;
            if (depth === 0) return SRC.slice(m.index, i + 1);
        }
    }
    throw new Error(`unbalanced braces in ${name}`);
}

/** A modal with a heading, a close X, a textarea and a Cancel button. */
function makeHarness() {
    const mk = (tag, cls) => {
        const attrs = new Map();
        const el = {
            tagName: tag, id: '', classList: {
                _s: new Set(cls ? [cls] : []),
                add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
                contains(c) { return this._s.has(c); },
            },
            offsetParent: {}, children: [],
            matches: () => false,
            hasAttribute: (k) => attrs.has(k),
            scrollIntoView() { el.scrolled = true; },
            prepend(child) { el.children.unshift(child); child.parentElement = el; },
            setAttribute: (k, v) => attrs.set(k, String(v)),
            getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
            removeAttribute: (k) => attrs.delete(k),
            addEventListener(k, fn) { (el._l = el._l || {})[k] = fn; },
            removeEventListener(k) { if (el._l) delete el._l[k]; },
            focus() { doc.activeElement = el; },
            _attrs: attrs,
        };
        return el;
    };
    const heading = mk('H3'); heading.id = '';
    const closeX = mk('BUTTON', 'modal-close');
    const box = mk('TEXTAREA');
    const cancel = mk('BUTTON');
    const modal = mk('DIV', 'modal');
    modal.querySelector = (sel) => (/h1|h2|h3|h4/i.test(sel) ? heading : null);
    modal.querySelectorAll = () => [closeX, box, cancel];
    const opener = mk('BUTTON');
    const main = mk('MAIN');
    main.prepend(opener);
    const doc = {
        body: mk('BODY'),
        querySelector: (sel) => sel === '.dashboard-main' ? main : null,
        activeElement: opener,
        getElementById: (id) => (id === 'group-message-modal' ? modal : null),
    };
    return { mk, doc, main, modal, heading, closeX, box, cancel, opener };
}

/** Build a Dashboard stub carrying the REAL open/close methods. */
function loadDashboard(h) {
    const ctx = { document: h.doc, Array, Object, console: { warn() {}, error() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/shared/mv-core.js'), ctx);
    vm.runInContext(
        'globalThis.Dashboard = {\n' +
        SRC.match(/\n    _MODAL_FOCUSABLE: [\s\S]*?\n\n/)[0] +
        extractMethod('_cssEscape') + ',\n' +
        extractMethod('_modalFocusables') + ',\n' +
        extractMethod('openModal') + ',\n' +
        extractMethod('closeModal') + '\n};', ctx);
    return ctx.Dashboard;
}

test('case 1: opening marks the container as a dialog and names it', () => {
    const h = makeHarness();
    loadDashboard(h).openModal('group-message-modal');
    assert.equal(h.modal.getAttribute('role'), 'dialog');
    assert.equal(h.modal.getAttribute('aria-modal'), null);
    assert.equal(h.main.children[0], h.modal);
    assert.equal(h.modal.scrolled, true);
    assert.equal(h.opener.hasAttribute('inert'), true);
    assert.equal(h.modal.getAttribute('aria-labelledby'), 'group-message-modal-title',
        'a dialog that announces only as "dialog" tells the teacher nothing');
});

test('case 2: focus moves into the dialog, past the close X', () => {
    const h = makeHarness();
    loadDashboard(h).openModal('group-message-modal');
    assert.equal(h.doc.activeElement, h.box,
        'land on the message box, not on the decorative close button');
});

test('case 3: Escape closes it', () => {
    const h = makeHarness();
    const D = loadDashboard(h);
    D.openModal('group-message-modal');
    let prevented = false;
    h.modal._l.keydown({ key: 'Escape', preventDefault() { prevented = true; } });
    assert.ok(prevented);
    assert.equal(h.opener.hasAttribute('inert'), false);
    assert.equal(h.doc.activeElement, h.opener);
    assert.equal(h.modal.classList.contains('active'), false, 'Escape must dismiss the dialog');
});

test('case 4: Tab wraps inside the dialog instead of walking the dashboard', () => {
    const h = makeHarness();
    const D = loadDashboard(h);
    D.openModal('group-message-modal');
    h.doc.activeElement = h.cancel;              // the last focusable
    let prevented = false;
    h.modal._l.keydown({ key: 'Tab', shiftKey: false, preventDefault() { prevented = true; } });
    assert.ok(prevented, 'Tab off the end must be trapped');
    assert.equal(h.doc.activeElement, h.closeX, 'and wrap to the first control');
});

test('case 5: closing hands focus back to whatever opened it', () => {
    const h = makeHarness();
    const D = loadDashboard(h);
    D.openModal('group-message-modal');
    assert.notEqual(h.doc.activeElement, h.opener);
    D.closeModal('group-message-modal');
    assert.equal(h.doc.activeElement, h.opener,
        'without this the teacher is dropped at the top of the dashboard');
    assert.equal(h.modal.getAttribute('aria-modal'), null, 'a closed dialog is not modal');
});

test('case 6: the student app also keeps other content inert', () => {
    const student = read('ar-app/index.html') + read('ar-app/scene-viewer.html');
    assert.match(student, /setAttribute\('inert'/);
});

test('closing a card preserves an existing inert section', () => {
    const h = makeHarness();
    const section = h.mk('SECTION');
    section.setAttribute('inert', '');
    h.main.children.push(section);
    const D = loadDashboard(h);
    D.openModal('group-message-modal');
    assert.equal(h.opener.hasAttribute('inert'), true);
    D.closeModal('group-message-modal');
    assert.equal(h.opener.hasAttribute('inert'), false);
    assert.equal(section.hasAttribute('inert'), true);
});

test('a report returns to its Read report button after a live refresh', () => {
    const h = makeHarness();
    const D = loadDashboard(h);
    const fresh = h.mk('BUTTON');
    h.opener.setAttribute('data-draft', 'lesson-1');
    h.doc.getElementById = id => id === 'report-dialog' ? h.modal : null;
    D.openModal('report-dialog');
    h.opener.isConnected = false;
    h.doc.querySelector = sel => sel === '[data-draft="lesson-1"]' ? fresh : null;
    D.closeModal('report-dialog');
    assert.equal(h.doc.activeElement, fresh);
});
