/**
 * The teacher dashboard's five modals were not dialogs.
 *
 * broadcast-modal, group-message-modal, alert-modal (index.html) plus the
 * diagnostic and session-code modals built at runtime are all plain
 * `<div class="modal">` containers, and openModal/closeModal did exactly one
 * thing each: add and remove a CSS class. A grep of dashboard.js and
 * teacher-dashboard/index.html for `focus(`, `keydown`, `Escape`,
 * `role="dialog"` and `aria-modal` returned nothing at all.
 *
 * So a teacher pressed "Message team", the overlay appeared, and focus stayed
 * on the button behind it. Tab then walked the dashboard underneath — which is
 * still fully interactive — while the dialog sat on screen, and Escape did
 * nothing. Closing dropped focus to body, i.e. back to the top of the page.
 *
 * The student app fixed and pinned the same defect class (in
 * modal-focus-management and ar-overlay-dialog-a11y). It never reached the
 * teacher side, and no test pinned the dashboard modals.
 *
 * The wiring is centralised in openModal/closeModal rather than added to the
 * five markup blocks, because two of the five are BUILT at runtime and would
 * otherwise need their own copy — and because every existing caller then keeps
 * working untouched.
 *
 * Fails against the unmodified tree: 5 of 6
 * (case 6 pins the student-app precedent and passes either way)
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
            offsetParent: {},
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
    const doc = {
        activeElement: opener,
        getElementById: (id) => (id === 'group-message-modal' ? modal : null),
    };
    return { doc, modal, heading, closeX, box, cancel, opener };
}

/** Build a Dashboard stub carrying the REAL open/close methods. */
function loadDashboard(h) {
    const ctx = { document: h.doc, Array, Object, console: { warn() {}, error() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(
        'globalThis.Dashboard = {\n' +
        SRC.match(/\n    _MODAL_FOCUSABLE: [\s\S]*?\n\n/)[0] +
        extractMethod('_modalFocusables') + ',\n' +
        extractMethod('openModal') + ',\n' +
        extractMethod('closeModal') + '\n};', ctx);
    return ctx.Dashboard;
}

test('case 1: opening marks the container as a dialog and names it', () => {
    const h = makeHarness();
    loadDashboard(h).openModal('group-message-modal');
    assert.equal(h.modal.getAttribute('role'), 'dialog');
    assert.equal(h.modal.getAttribute('aria-modal'), 'true');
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

test('case 6: the student app still shows the pattern being matched', () => {
    const student = read('ar-app/index.html') + read('ar-app/scene-viewer.html');
    assert.match(student, /aria-modal/, 'the precedent this fix follows must still exist');
});
