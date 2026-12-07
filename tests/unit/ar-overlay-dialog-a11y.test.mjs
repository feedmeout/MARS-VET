/**
 * The AR overlays were not dialogs.
 *
 * Decide, Talk, Info, Vocabulary and Characters all open as centred fixed
 * overlays over the camera view. A grep of scene-viewer.html for
 * `role="dialog"`, `aria-modal`, `.focus()`, `keydown` and `Escape` returned
 * ZERO matches for any of them.
 *
 * So a student navigating by keyboard pressed Enter on "Decide", the modal
 * appeared, and focus stayed on the button in the bottom bar behind it. They
 * then had to Tab forward through the remaining bottom controls to reach the
 * answer options; nothing announced that a modal had opened; and Escape did
 * nothing — the only way out was a "−" the modal does not explain. The
 * Decision point is the core graded interaction of the AR scene.
 *
 * The fix is a small layer keyed on the one thing all five overlays agree on
 * — `.active`, plus not display:none — because they do NOT share an open
 * path: Info/Vocab/Characters toggle from the page, Talk goes through
 * dialogueSystem.hide(), and the decision modal is opened by
 * decision-system.js. Watching the state rather than the callers is what
 * covers the decision modal without reaching into another module.
 *
 * The tests are BEHAVIOURAL, not a source scan: the real IIFE is lifted
 * out of the page and run against a fake DOM, and the assertions are about
 * where focus ends up and what Escape does.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'scene-viewer.html'), 'utf8');

/** The whole `window.MarsArDialogs = (function () { … })();` statement. */
function extractModule() {
    const start = SRC.indexOf('window.MarsArDialogs = (function () {');
    assert.notEqual(start, -1, 'the dialog module is missing from scene-viewer.html');
    let depth = 0, i = SRC.indexOf('{', start), inStr = null, inLine = false, inBlock = false;
    for (; i < SRC.length; i++) {
        const c = SRC[i], next = SRC[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, 'the dialog module braces did not balance');
    // Up to and including the closing `)();`
    const end = SRC.indexOf(';', SRC.indexOf(')', i));
    return SRC.slice(start, end + 1);
}

// ---------------------------------------------------------------------------
// A DOM small enough to reason about and real enough to be worth trusting.
// ---------------------------------------------------------------------------

function makeNode(id, doc) {
    const classes = new Set();
    const attrs = new Map();
    const node = {
        id,
        children: [],
        style: { display: '' },
        offsetParent: {},                 // "rendered", for focusablesIn
        classList: {
            add: (c) => classes.add(c),
            remove: (c) => classes.delete(c),
            contains: (c) => classes.has(c),
        },
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        setAttribute: (k, v) => attrs.set(k, String(v)),
        removeAttribute: (k) => attrs.delete(k),
        hasAttribute: (k) => attrs.has(k),
        focus() { doc.activeElement = node; },
        contains: (other) => other === node || node.children.indexOf(other) !== -1,
        querySelectorAll: () => node.children.slice(),
        _attrs: attrs,
    };
    return node;
}

const PANELS = ['decision-container', 'dialogue-container', 'ar-info-panel',
                'vocab-panel', 'agents-panel'];
const TITLES = { 'decision-container': 'decision-title', 'dialogue-container': 'npc-name',
                 'ar-info-panel': 'info-panel-title', 'vocab-panel': 'vocab-panel-title',
                 'agents-panel': 'agents-panel-title' };

function makeWorld({ buttonsPer = 2 } = {}) {
    const byId = new Map();
    const doc = {
        readyState: 'complete',
        activeElement: null,
        body: null,
        listeners: {},
        getElementById: (id) => byId.get(id) || null,
        addEventListener: (type, fn) => { (doc.listeners[type] ||= []).push(fn); },
    };
    doc.body = makeNode('body', doc);
    doc.activeElement = doc.body;

    for (const id of PANELS) {
        const node = makeNode(id, doc);
        // Vocab and Characters start hidden inline, as in the page.
        if (id === 'vocab-panel' || id === 'agents-panel') node.style.display = 'none';
        for (let i = 0; i < buttonsPer; i++) {
            const b = makeNode(id + '-btn' + i, doc);
            node.children.push(b);
        }
        byId.set(id, node);
        const t = makeNode(TITLES[id], doc);
        byId.set(TITLES[id], t);
    }
    // The control the student was on before opening anything.
    const trigger = makeNode('decide-btn', doc);
    byId.set('decide-btn', trigger);

    const closed = [];
    const win = {
        minimizeDecision: () => { closed.push('decision-container'); shut(byId.get('decision-container')); },
        closeDialogue: () => { closed.push('dialogue-container'); shut(byId.get('dialogue-container')); },
        toggleInfoPanel: () => { closed.push('ar-info-panel'); shut(byId.get('ar-info-panel')); },
        toggleVocabPanel: () => { closed.push('vocab-panel'); shut(byId.get('vocab-panel')); },
        toggleAgentsPanel: () => { closed.push('agents-panel'); shut(byId.get('agents-panel')); },
    };

    const ctx = {
        window: win, document: doc,
        Array, Object, String, Boolean,
        MutationObserver: undefined,        // absent: sync() is driven directly
        console: { log() {}, warn() {} },
    };
    vm.createContext(ctx);
    vm.runInContext(extractModule(), ctx);
    const api = win.MarsArDialogs;
    assert.ok(api && typeof api.sync === 'function', 'the module did not export sync()');

    return { doc, byId, api, closed, trigger,
             open: (id) => { openPanel(byId.get(id)); api.sync(); },
             close: (id) => { shut(byId.get(id)); api.sync(); },
             key: (k, opts = {}) => {
                 let prevented = false;
                 api._onKeydown({ key: k, shiftKey: !!opts.shiftKey,
                                  preventDefault: () => { prevented = true; } });
                 return prevented;
             } };
}

function openPanel(node) { node.classList.add('active'); node.style.display = 'block'; }
function shut(node) { node.classList.remove('active'); node.style.display = 'none'; }

// ---------------------------------------------------------------------------
// Focus.
// ---------------------------------------------------------------------------

test('opening a dialog moves focus into it', () => {
    // The finding. show() did `classList.add('active')` and nothing else, so
    // focus stayed on the Decide button in the bar behind the modal.
    const w = makeWorld();
    w.doc.activeElement = w.trigger;
    w.open('decision-container');
    assert.equal(w.doc.activeElement.id, 'decision-container-btn0',
        'focus should be on the first answer option');
});

test('closing it puts focus back where the student was', () => {
    const w = makeWorld();
    w.doc.activeElement = w.trigger;
    w.open('decision-container');
    w.close('decision-container');
    assert.equal(w.doc.activeElement.id, 'decide-btn');
});

test('focus is NOT yanked back if the student has moved on', () => {
    // Restoring unconditionally would be its own bug: a panel closing in the
    // background would steal focus from whatever they are doing now.
    const w = makeWorld();
    w.doc.activeElement = w.trigger;
    w.open('ar-info-panel');
    const elsewhere = w.byId.get('vocab-panel-title');
    w.doc.activeElement = elsewhere;
    w.close('ar-info-panel');
    assert.equal(w.doc.activeElement, elsewhere);
});

test('a dialog with nothing focusable yet still takes focus itself', () => {
    // Decision options render asynchronously. Leaving focus on the button
    // behind the modal is the exact failure being fixed, so the dialog takes
    // it and announces its own name instead.
    const w = makeWorld({ buttonsPer: 0 });
    w.doc.activeElement = w.trigger;
    w.open('decision-container');
    assert.equal(w.doc.activeElement.id, 'decision-container');
    assert.equal(w.byId.get('decision-container').getAttribute('tabindex'), '-1');
});

// ---------------------------------------------------------------------------
// Escape.
// ---------------------------------------------------------------------------

test('Escape closes the dialog', () => {
    // There was no keydown handler anywhere in the file.
    const w = makeWorld();
    w.open('decision-container');
    const prevented = w.key('Escape');
    assert.equal(prevented, true, 'Escape must be consumed, not left to bubble');
    assert.deepEqual(w.closed, ['decision-container']);
    assert.equal(w.api._stack().join(','), '');
});

test('Escape uses the page\'s OWN close path, not a bare class removal', () => {
    // toggleVocabPanel/closeAllPanels carry the "one panel at a time"
    // bookkeeping. Ripping `.active` off directly would leave that state
    // disagreeing with the screen.
    const w = makeWorld();
    w.open('vocab-panel');
    w.key('Escape');
    assert.deepEqual(w.closed, ['vocab-panel'],
        'it should have gone through window.toggleVocabPanel');
});

test('Escape with nothing open is left alone', () => {
    // The AR scene has its own key handling; consuming Escape unconditionally
    // would take it from whatever else wants it.
    const w = makeWorld();
    assert.equal(w.key('Escape'), false);
    assert.deepEqual(w.closed, []);
});

test('Escape closes the one on top, not the first ever opened', () => {
    const w = makeWorld();
    w.open('ar-info-panel');
    w.open('decision-container');
    w.key('Escape');
    assert.deepEqual(w.closed, ['decision-container']);
    assert.equal(w.api._stack().join(','), 'ar-info-panel');
});

// ---------------------------------------------------------------------------
// The Tab trap.
// ---------------------------------------------------------------------------

test('Tab off the last control wraps to the first, not out to the bar', () => {
    // Without the trap, Tab walks straight out into the bottom control bar that
    // the modal is covering — which is how the student ended up hunting.
    const w = makeWorld();
    w.open('decision-container');
    w.doc.activeElement = w.byId.get('decision-container').children[1];
    assert.equal(w.key('Tab'), true);
    assert.equal(w.doc.activeElement.id, 'decision-container-btn0');
});

test('Shift+Tab off the first wraps to the last', () => {
    const w = makeWorld();
    w.open('decision-container');
    w.doc.activeElement = w.byId.get('decision-container').children[0];
    assert.equal(w.key('Tab', { shiftKey: true }), true);
    assert.equal(w.doc.activeElement.id, 'decision-container-btn1');
});

test('Tab in the middle of a dialog is left alone', () => {
    // Trapping every Tab would break normal movement inside the dialog.
    const w = makeWorld({ buttonsPer: 3 });
    w.open('decision-container');
    w.doc.activeElement = w.byId.get('decision-container').children[0];
    assert.equal(w.key('Tab'), false, 'the browser should handle this one');
});

test('Tab from outside is pulled back in', () => {
    const w = makeWorld();
    w.open('decision-container');
    w.doc.activeElement = w.trigger;
    assert.equal(w.key('Tab'), true);
    assert.equal(w.doc.activeElement.id, 'decision-container-btn0');
});

// ---------------------------------------------------------------------------
// Semantics.
// ---------------------------------------------------------------------------

// Since 7 Dec 2026 four of the five open in the findings panel's place, in
// the page (owner's test: a character's box sat over the clue card over the
// scene). Those four are labelled regions, not modal dialogs; Decide stays a
// sheet over the view and stays a dialog.
const IN_PAGE = ['dialogue-container', 'ar-info-panel', 'vocab-panel', 'agents-panel'];

test('Decide is a dialog; the four panels in the findings panel\'s place are labelled regions', () => {
    // The finding named all five, and the page had zero role="dialog".
    const w = makeWorld();
    w.api._start();
    for (const id of PANELS) {
        const node = w.byId.get(id);
        assert.equal(node.getAttribute('role'), IN_PAGE.includes(id) ? 'region' : 'dialog', id);
        assert.equal(node.getAttribute('aria-labelledby'), TITLES[id], id + ' needs a name');
    }
});

test('aria-modal appears on Decide while open and goes away when closed; never on a panel in the page', () => {
    // A permanent aria-modal on a hidden node tells a screen reader the rest
    // of the page is inert when it is not; a panel in the page leaves the
    // rest of the page as it is.
    const w = makeWorld();
    const dec = w.byId.get('decision-container');
    w.open('decision-container');
    assert.equal(dec.getAttribute('aria-modal'), 'true');
    w.close('decision-container');
    assert.equal(dec.getAttribute('aria-modal'), null);
    const node = w.byId.get('agents-panel');
    w.open('agents-panel');
    assert.equal(node.getAttribute('aria-modal'), null);
    w.close('agents-panel');
    assert.equal(node.getAttribute('aria-modal'), null);
});

test('every registered id and title exists in the page', () => {
    // A registry entry naming an element that is not there would silently
    // leave that overlay unfixed.
    for (const entry of makeWorld().api._registry) {
        assert.ok(SRC.includes('id="' + entry.id + '"'), 'missing ' + entry.id);
        assert.ok(SRC.includes('id="' + entry.labelledBy + '"'), 'missing ' + entry.labelledBy);
    }
});

test('the registry covers exactly the five overlays the audit named', () => {
    // Joined, not deepEqual: the registry array is built inside the VM
    // realm, so it fails a prototype-identity check its contents pass.
    const ids = Array.from(makeWorld().api._registry, (r) => r.id).sort();
    assert.equal(ids.join(','), PANELS.slice().sort().join(','));
});

// ---------------------------------------------------------------------------
// Not breaking what was there.
// ---------------------------------------------------------------------------

test('sync() is idempotent', () => {
    // It runs on every attribute mutation of five nodes. Re-entering the
    // open path each time would re-steal focus while a student types.
    const w = makeWorld();
    w.doc.activeElement = w.trigger;
    w.open('decision-container');
    w.doc.activeElement = w.byId.get('decision-container').children[1];
    w.api.sync();
    w.api.sync();
    assert.equal(w.doc.activeElement.id, 'decision-container-btn1',
        'a second sync must not drag focus back to the first control');
    assert.equal(w.api._stack().join(','), 'decision-container');
});

test('a hidden panel that still carries .active is not treated as open', () => {
    // Vocab and Characters toggle BOTH display and the class, and
    // closeAllPanels() sets display first. Reading only the class would call
    // a hidden panel open and move focus into it.
    const w = makeWorld();
    const node = w.byId.get('vocab-panel');
    node.classList.add('active');
    node.style.display = 'none';
    w.api.sync();
    assert.equal(w.api._stack().join(','), '');
});

test('the close buttons the overlays already had are untouched', () => {
    // Each overlay had a working × / − with an aria-label. The row adds a
    // second way out; it does not replace the first.
    for (const onclick of ['toggleInfoPanel()', 'closeDialogue()', 'minimizeDecision()',
                           'toggleVocabPanel()', 'toggleAgentsPanel()']) {
        assert.ok(SRC.includes('onclick="' + onclick + '"'), 'lost the close control for ' + onclick);
    }
    assert.ok(SRC.includes('aria-label="Close"'));
    assert.ok(SRC.includes('aria-label="Minimize"'));
});

test('the keydown listener is registered in capture, on the document', () => {
    // The overlays are not ancestors of the bottom bar, so a bubbling
    // listener on the dialog would never see a keypress made while focus was
    // still outside it.
    assert.match(SRC, /document\.addEventListener\('keydown', onKeydown, true\)/);
});

// ---------------------------------------------------------------------------
// A dialog built AFTER start(), on top of one of the five.
//
// decision-system.js builds its "Confirm your answer" card when an option is
// picked and appends it to <body>, so it is a SIBLING of #decision-container,
// not a child. The MarsArDialogs keydown is on document in the CAPTURE phase, so
// it ran first and applied the DECISION MODAL's trap to keys meant for the
// card: Tab dragged the student out of the confirm and back into the modal it
// was covering, and Escape closed that modal instead of the confirm on top —
// leaving the card orphaned over a closed modal.
//
// pushTransient lets an ad-hoc dialog take the top of the stack for its
// lifetime. Behavioural, like everything above it.
// ---------------------------------------------------------------------------

/** The confirm card, with its two buttons, as decision-system builds it. */
function makeConfirmCard(w) {
    const card = makeNode('decision-confirm', w.doc);
    card.children.push(makeNode('dc-cancel', w.doc));
    card.children.push(makeNode('dc-ok', w.doc));
    w.byId.set('decision-confirm', card);
    return card;
}

test('a transient dialog takes the top of the stack', () => {
    const w = makeWorld();
    w.open('decision-container');
    const card = makeConfirmCard(w);
    let dismissed = 0;
    w.api.pushTransient(card, () => { dismissed++; });
    assert.equal(w.api._stack().join(','), 'decision-container,decision-confirm',
        'the card must sit ON TOP of the modal it covers');
});

test('Escape closes the confirm, not the modal underneath', () => {
    // The finding. Escape used to run minimizeDecision() — the student lost
    // the whole decision modal and kept the orphaned confirm card.
    const w = makeWorld();
    w.open('decision-container');
    const card = makeConfirmCard(w);
    let dismissed = 0;
    w.api.pushTransient(card, () => { dismissed++; });
    w.key('Escape');
    assert.equal(dismissed, 1, 'the card\'s own dismiss must run');
    assert.ok(!w.closed.includes('decision-container'),
        'the decision modal must NOT be closed out from under it');
});

test('Tab stays in the confirm instead of being pulled into the modal', () => {
    const w = makeWorld();
    w.open('decision-container');
    const card = makeConfirmCard(w);
    w.api.pushTransient(card, () => {});
    // Focus starts inside the card (pushTransient's focusInto).
    assert.ok(card.contains(w.doc.activeElement),
        'pushTransient must move focus into the card');
    w.doc.activeElement = card.children[card.children.length - 1];
    w.key('Tab');
    assert.ok(card.contains(w.doc.activeElement),
        'the wrap must land back inside the CARD, not in the decision modal');
});

test('popping it hands the stack back to the modal', () => {
    const w = makeWorld();
    w.open('decision-container');
    const card = makeConfirmCard(w);
    w.api.pushTransient(card, () => {});
    w.api.popTransient(card);
    assert.equal(w.api._stack().join(','), 'decision-container',
        'the modal is the top again once the confirm is gone');
    // And the registry must not keep a stale entry for a node that is gone.
    assert.equal(w.api._registry.filter(r => r.id === 'decision-confirm').length, 0);
});

test('after popping, Escape closes the modal again', () => {
    // The stack has to be genuinely restored, not just look restored.
    const w = makeWorld();
    w.open('decision-container');
    const card = makeConfirmCard(w);
    w.api.pushTransient(card, () => {});
    w.api.popTransient(card);
    w.key('Escape');
    assert.ok(w.closed.includes('decision-container'));
});

test('sync() leaves a transient entry alone', () => {
    // sync() reconciles on `.active`, which a body-level overlay never sets.
    // Without the guard it would pop the card off the moment anything else
    // triggered a reconcile.
    const w = makeWorld();
    w.open('decision-container');
    const card = makeConfirmCard(w);
    w.api.pushTransient(card, () => {});
    w.api.sync();
    assert.equal(w.api._stack().join(','), 'decision-container,decision-confirm');
});

test('pushing the same card twice is a no-op', () => {
    const w = makeWorld();
    w.open('decision-container');
    const card = makeConfirmCard(w);
    w.api.pushTransient(card, () => {});
    w.api.pushTransient(card, () => {});
    assert.equal(w.api._stack().filter(id => id === 'decision-confirm').length, 1);
});

test('decision-system registers and unregisters its confirm', () => {
    // The consumer side. Guarded on MarsArDialogs existing, because
    // index.html loads decision-system.js with no AR page around it.
    const DS = readFileSync(resolve(repo, 'ar-app', 'js', 'decision-system.js'), 'utf8');
    const at = DS.indexOf('_styledConfirm(answerText)');
    assert.notEqual(at, -1);
    // Anchor on the METHOD DEFINITION, not on `_injectConfirmStyles()` — that
    // string also appears as a CALL in the first line of _styledConfirm itself,
    // which would slice the body away to nothing.
    const end = DS.indexOf('\n    _injectConfirmStyles() {', at);
    assert.notEqual(end, -1);
    const body = DS.slice(at, end);
    assert.match(body, /overlay\.id = 'decision-confirm';/,
        'the stack is keyed on an id, so the overlay needs one');
    assert.match(body, /dialogs && dialogs\.pushTransient/);
    assert.match(body, /dialogs && dialogs\.popTransient/);
    assert.ok(body.indexOf('popTransient') < body.indexOf('overlay.remove()'),
        'unregister before removing, so the stack never points at a dead node');
});
