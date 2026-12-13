/**
 * The AR overlays behave as dialogs for keyboard and screen-reader users.
 *
 * Decide, Talk, Info and Characters all open as overlays over the camera view.
 * Decision point is the core graded interaction of the AR scene, so for each:
 * focus moves into the overlay on open and returns to its opener on close,
 * something announces that it opened, and Escape closes it (or steps back).
 *
 * The layer is keyed on the one thing the overlays agree on, `.active` plus not
 * display:none, because they do NOT share an open path: Info/Characters toggle
 * from the page, Talk goes through dialogueSystem.hide(), and the decision modal
 * is opened by decision-system.js. Watching the state, not the callers, covers
 * the decision modal without reaching into another module.
 *
 * Decide is a page under the header, not a sheet over the scene, and so are
 * Station Info, Characters and a character's line (owner's phone test,
 * 11 December 2026; they opened in the findings panel's place). Each is a
 * labelled region, Tab is not held in it (the header's ← Back, its way out,
 * stays in reach), and what it covers, the scene, the findings panel and the
 * bar, is inert while it is open, so neither Tab nor a tap can land on what
 * cannot be seen. A page that takes another's place (a character's line after
 * Characters) is uncovered before focus goes in. Decide's confirm is a step
 * inside it, still pushed on the stack: Escape means "Choose again" and Tab
 * stays in its two buttons.
 *
 * The tests are BEHAVIOURAL, not a source scan: the real IIFE is lifted out of
 * the page and run against a fake DOM, and the assertions are about where
 * focus ends up and what Escape does.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readSource(resolve(repo, 'ar-app', 'scene-viewer.html'), 'utf8');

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
            toggle: (c, on) => { if (on === undefined ? !classes.has(c) : on) classes.add(c); else classes.delete(c); },
        },
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        setAttribute: (k, v) => attrs.set(k, String(v)),
        removeAttribute: (k) => attrs.delete(k),
        hasAttribute: (k) => attrs.has(k),
        // An inert node takes no focus, as in the browser.
        focus() { if (!attrs.has('inert')) doc.activeElement = node; },
        contains: (other) => other === node || node.children.indexOf(other) !== -1,
        querySelectorAll: () => node.children.slice(),
        _attrs: attrs,
    };
    return node;
}

const PANELS = ['decision-container', 'dialogue-container', 'ar-info-panel',
                'agents-panel'];
const TITLES = { 'decision-container': 'decision-title', 'dialogue-container': 'npc-name',
                 'ar-info-panel': 'info-panel-title', 'agents-panel': 'agents-panel-title' };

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
        // Characters starts hidden inline, as in the page.
        if (id === 'agents-panel') node.style.display = 'none';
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
    // show() must do more than `classList.add('active')`: otherwise focus stays
    // on the Decide button in the bar behind the modal.
    // A page takes focus itself, so its name is read first and Tab goes on
    // in order. On Decide the first control is the guide's tip, which the
    // guide replaces a moment later: focus left there fell to the body.
    const w = makeWorld();
    for (const id of PANELS) {
        w.doc.activeElement = w.trigger;
        w.open(id);
        const page = w.byId.get(id);
        assert.equal(w.doc.activeElement, page, id + ': the page itself');
        assert.equal(page.getAttribute('tabindex'), '-1', id);
        w.close(id);
    }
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
    const elsewhere = w.byId.get('agents-panel-title');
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
    // toggleAgentsPanel/closeAllPanels carry the "one panel at a time"
    // bookkeeping. Ripping `.active` off directly would leave that state
    // disagreeing with the screen.
    const w = makeWorld();
    w.open('agents-panel');
    w.key('Escape');
    assert.deepEqual(w.closed, ['agents-panel'],
        'it should have gone through window.toggleAgentsPanel');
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
// Tab. Decide is a page now: Tab moves on as on any page, and what the page
// covers is inert (see "Cover" below), so it cannot land there.
// ---------------------------------------------------------------------------

test('Tab off the Decide page is left to the browser, not wrapped', () => {
    // A trap here would keep focus off the header's ← Back, the page's way
    // out (the sheet's "−" went with the sheet).
    const w = makeWorld();
    w.open('decision-container');
    w.doc.activeElement = w.byId.get('decision-container').children[1];
    assert.equal(w.key('Tab'), false);
    w.doc.activeElement = w.byId.get('decision-container').children[0];
    assert.equal(w.key('Tab', { shiftKey: true }), false);
});

test('Tab in the middle of a dialog is left alone', () => {
    // Trapping every Tab would break normal movement inside the dialog.
    const w = makeWorld({ buttonsPer: 3 });
    w.open('decision-container');
    w.doc.activeElement = w.byId.get('decision-container').children[0];
    assert.equal(w.key('Tab'), false, 'the browser should handle this one');
});

test('Tab from the header is not pulled into the page', () => {
    const w = makeWorld();
    w.open('decision-container');
    w.doc.activeElement = w.trigger;
    assert.equal(w.key('Tab'), false);
    assert.equal(w.doc.activeElement, w.trigger);
});

// ---------------------------------------------------------------------------
// Cover. While Decide is open, the body's other children are inert, except
// the header and the open demo's DEMO bar; closing it gives back exactly what
// it took.
// ---------------------------------------------------------------------------

/** A body of header, DEMO bar, scene, findings panel and bar, with the four pages. */
function withBody(w) {
    const node = (id, cls) => {
        const n = makeNode(id, w.doc);
        n.matches = (sel) => sel.split(',').some((x) => x.trim() === '.' + cls || x.trim() === '#' + id);
        return n;
    };
    const parts = { header: node('ar-header-node', 'ar-header'), ribbon: node('marsvet-demo-ribbon', 'mv-demo-bar'),
        scene: node('scene-container', 'scene-container'), findings: node('inspection-findings', 'fd'),
        bar: node('bottom-controls', 'bottom-controls'), already: node('consent-overlay', 'consent') };
    parts.already.setAttribute('inert', '');
    const pages = PANELS.map((id) => w.byId.get(id));
    for (const page of pages) page.matches = () => false;
    w.doc.body.children = [parts.header, parts.ribbon, parts.scene, parts.findings, parts.bar, parts.already].concat(pages);
    // The Decide button sits in the bar, and an inert bar takes no focus.
    parts.bar.children.push(w.trigger);
    w.trigger.focus = () => { if (!parts.bar.hasAttribute('inert')) w.doc.activeElement = w.trigger; };
    return parts;
}

test('Decide covers the scene, the findings panel and the bar, and leaves the header', () => {
    const w = makeWorld();
    const p = withBody(w);
    w.open('decision-container');
    for (const k of ['scene', 'findings', 'bar']) assert.ok(p[k].hasAttribute('inert'), k + ' is covered');
    for (const k of ['header', 'ribbon']) assert.ok(!p[k].hasAttribute('inert'), k + ' stays in reach');
    assert.ok(!w.byId.get('decision-container').hasAttribute('inert'), 'the page itself takes focus');
    w.close('decision-container');
    for (const k of ['scene', 'findings', 'bar']) assert.ok(!p[k].hasAttribute('inert'), k + ' is back');
    assert.ok(p.already.hasAttribute('inert'), 'what was inert before stays inert');
});

test('closing it gives focus back to the Decide button, in the bar it uncovered', () => {
    // The order matters: focus cannot land in an inert bar, so the cover
    // lifts before focus is put back.
    const w = makeWorld();
    withBody(w);
    w.doc.activeElement = w.trigger;
    w.open('decision-container');
    assert.notEqual(w.doc.activeElement, w.trigger, 'focus went into the page');
    w.close('decision-container');
    assert.equal(w.doc.activeElement, w.trigger);
});

test('Station Info, Characters and a character\'s line cover what Decide covers; the findings panel marks them, not Decide', () => {
    const w = makeWorld();
    const p = withBody(w);
    w.byId.set('inspection-findings', p.findings);
    for (const id of ['ar-info-panel', 'agents-panel', 'dialogue-container']) {
        w.open(id);
        for (const k of ['scene', 'findings', 'bar']) assert.ok(p[k].hasAttribute('inert'), id + ': ' + k + ' is covered');
        for (const k of ['header', 'ribbon']) assert.ok(!p[k].hasAttribute('inert'), id + ': ' + k + ' stays in reach');
        assert.ok(!w.byId.get(id).hasAttribute('inert'), id + ' itself is not covered');
        // .has-layer: the collaboration nudge waits while one is open.
        assert.ok(p.findings.classList.contains('has-layer'), id + ' marks the findings panel');
        w.close(id);
        for (const k of ['scene', 'findings', 'bar']) assert.ok(!p[k].hasAttribute('inert'), id + ': ' + k + ' is back');
        assert.ok(!p.findings.classList.contains('has-layer'));
    }
    w.open('decision-container');
    assert.ok(!p.findings.classList.contains('has-layer'), 'Decide does not mark it');
});

test('a character\'s line that takes Characters\' place is uncovered before focus goes in, and closing it gives focus back', () => {
    // Characters covered every other child of the body, the line's page among
    // them: focus put into the line before the cover was worked out again
    // fell on an inert node and was lost.
    const w = makeWorld();
    const p = withBody(w);
    w.doc.activeElement = w.trigger;
    w.open('agents-panel');
    assert.ok(w.byId.get('dialogue-container').hasAttribute('inert'), 'the line\'s page is covered by Characters');
    // A tap on a character: Characters hides and the line opens, one sync.
    shut(w.byId.get('agents-panel'));
    openPanel(w.byId.get('dialogue-container'));
    w.api.sync();
    assert.ok(!w.byId.get('dialogue-container').hasAttribute('inert'));
    assert.equal(w.doc.activeElement, w.byId.get('dialogue-container'), 'focus is on the line');
    assert.ok(p.bar.hasAttribute('inert') && p.scene.hasAttribute('inert'), 'the scene and the bar stay covered');
    w.close('dialogue-container');
    assert.ok(!p.bar.hasAttribute('inert'));
    assert.equal(w.doc.activeElement, w.trigger, 'focus back where the student was before Characters');
});

test('Decide opened over Station Info: both pages stay in reach, the rest covered', () => {
    const w = makeWorld();
    const p = withBody(w);
    w.open('ar-info-panel');
    w.open('decision-container');
    assert.ok(!w.byId.get('ar-info-panel').hasAttribute('inert'));
    assert.ok(!w.byId.get('decision-container').hasAttribute('inert'));
    w.key('Escape');
    assert.equal(w.api._stack().join(','), 'ar-info-panel');
    assert.ok(!w.byId.get('ar-info-panel').hasAttribute('inert'), 'Station Info is still in reach');
    assert.ok(w.byId.get('decision-container').hasAttribute('inert'), 'the closed Decide page is covered');
    assert.ok(p.bar.hasAttribute('inert') && p.scene.hasAttribute('inert'));
});

// ---------------------------------------------------------------------------
// Semantics.
// ---------------------------------------------------------------------------

// All four are pages under the header: labelled regions, not modal dialogs.
test('all four are labelled regions and pages under the header', () => {
    // Each needs a role and a name.
    const w = makeWorld();
    w.api._start();
    for (const id of PANELS) {
        const node = w.byId.get(id);
        assert.equal(node.getAttribute('role'), 'region', id);
        assert.equal(node.getAttribute('aria-labelledby'), TITLES[id], id + ' needs a name');
    }
    for (const entry of w.api._registry) {
        assert.ok(entry.inPage && entry.page, entry.id + ' is a page in the page');
        assert.equal(!!entry.layer, entry.id !== 'decision-container', entry.id + ': the findings panel marks all but Decide');
    }
});

test('aria-modal never appears: what a page covers is made inert instead', () => {
    // aria-modal on Decide would hide the header, and its ← Back, from a
    // screen reader; the cover takes the hidden parts away instead.
    const w = makeWorld();
    for (const id of ['decision-container', 'agents-panel']) {
        const node = w.byId.get(id);
        w.open(id);
        assert.equal(node.getAttribute('aria-modal'), null, id);
        w.close(id);
        assert.equal(node.getAttribute('aria-modal'), null, id);
    }
});

test('every registered id and title exists in the page', () => {
    // A registry entry naming an element that is not there would silently
    // leave that overlay unfixed.
    for (const entry of makeWorld().api._registry) {
        assert.ok(SRC.includes('id="' + entry.id + '"'), 'missing ' + entry.id);
        assert.ok(SRC.includes('id="' + entry.labelledBy + '"'), 'missing ' + entry.labelledBy);
    }
});

test('the registry covers exactly the overlays the audit named, less Vocabulary', () => {
    // Joined, not deepEqual: the registry array is built inside the VM
    // realm, so it fails a prototype-identity check its contents pass.
    const ids = Array.from(makeWorld().api._registry, (r) => r.id).sort();
    assert.equal(ids.join(','), PANELS.slice().sort().join(','));
});

// ---------------------------------------------------------------------------
// Not breaking what was there.
// ---------------------------------------------------------------------------

test('sync() is idempotent', () => {
    // It runs on every attribute mutation of four nodes. Re-entering the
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
    // Characters toggles BOTH display and the class, and closeAllPanels()
    // sets display first. Reading only the class would call a hidden panel
    // open and move focus into it.
    const w = makeWorld();
    const node = w.byId.get('agents-panel');
    node.classList.add('active');
    node.style.display = 'none';
    w.api.sync();
    assert.equal(w.api._stack().join(','), '');
});

test('every overlay keeps a visible way out', () => {
    // The three panels keep their ×. Decide's "−" went with the sheet: the
    // header's ← Back closes the page first (goBackSmart), as Escape does.
    for (const onclick of ['toggleInfoPanel()', 'closeDialogue()',
                           'toggleAgentsPanel()']) {
        assert.ok(SRC.includes('data-on-click="' + onclick + '"'), 'lost the close control for ' + onclick);
    }
    assert.ok(SRC.includes('aria-label="Close"'));
    assert.ok(!SRC.includes('aria-label="Minimize"'), 'no second way out on the Decide page');
    const back = SRC.slice(SRC.indexOf('window.goBackSmart = function() {'));
    assert.match(back.slice(0, 600), /decide\.classList\.contains\('active'\) && window\.minimizeDecision\) \{\s*window\.minimizeDecision\(\);\s*return;/);
});

test('the keydown listener is registered in capture, on the document', () => {
    // The overlays are not ancestors of the bottom bar, so a bubbling
    // listener on the dialog would never see a keypress made while focus was
    // still outside it.
    assert.match(SRC, /document\.addEventListener\('keydown', onKeydown, true\)/);
});

// ---------------------------------------------------------------------------
// A dialog built AFTER start(), on top of one of the four.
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
    // Escape must not run minimizeDecision(): the student would lose the
    // whole decision modal and keep the orphaned confirm card.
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
    const DS = readSource(resolve(repo, 'ar-app', 'js', 'decision-system.js'), 'utf8');
    const at = DS.indexOf('_styledConfirm(answerText, chosen) {');
    assert.notEqual(at, -1);
    // Anchor on the METHOD DEFINITION, not on `_injectConfirmStyles()` — that
    // string also appears as a CALL in the first line of _styledConfirm itself,
    // which would slice the body away to nothing.
    const end = DS.indexOf('\n    _injectConfirmStyles() {', at);
    assert.notEqual(end, -1);
    const body = DS.slice(at, end);
    assert.match(body, /step\.id = 'decision-confirm';/,
        'the stack is keyed on an id, so the step needs one');
    assert.match(body, /dialogs && dialogs\.pushTransient/);
    assert.match(body, /dialogs && dialogs\.popTransient/);
    assert.ok(body.indexOf('popTransient') < body.indexOf('step.remove()'),
        'unregister before removing, so the stack never points at a dead node');
    // A step in the Decide page, under the chosen option: not a card over a
    // dimmed screen.
    assert.match(body, /list\.parentNode\.insertBefore\(step, list\.nextSibling\)/);
    assert.doesNotMatch(body, /document\.body\.appendChild\(step\)|backdrop|e\.target === step/);
});
