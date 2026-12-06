/**
 * The class workspace in the teacher hub: the tab a class opens on, the
 * "Needs attention" rail, the team cards, the counts and the Teams toolbar
 * (user test of 2 Dec 2026, B2, and p6-29, p6-32, p6-34, p6-40).
 *
 * What was wrong: a class opened on Settings, a form of research and scoring
 * terms, first in the tab strip. The "Needs attention" rail stood beside every
 * class, with no lesson to watch ("Needs attention 0"), and squeezed the class
 * into about 530 px: the team cards sat in one sideways strip that cut Team C
 * and hid Team D. The Teams tab counted every student the teacher can see
 * ("31 students · 11 in the class · 4 not in a team yet": 11 + 4 is not 31),
 * a red "Delete All" stood beside "Export", and the × that takes a student off
 * a team was about 10 px.
 *
 * How it was seen: the user test (p1-partner, p5-teacher-phone,
 * p6-expert-desktop: screenshots of the Settings landing and the cut cards).
 *
 * The fix: the tabs read Teams · Session · Grading · Settings; a class opens on
 * Teams, or on Session while its lesson runs (mcDefaultTabFor), and a click on
 * the class already open keeps the tab. The rail shows only while a lesson
 * runs (mcAttnRailWanted), open beside the class whose lesson runs and folded
 * to a "Needs attention" button with the count beside any other, until the
 * teacher chooses (mcSyncAttnRail). Team cards wrap in a grid. The count line
 * counts the class's own students: "15 students · 11 in teams · 4 waiting".
 * "Delete all teams" sits in a "More" menu, and each × is a 44 px target on a
 * row of its own.
 *
 * Fails against the unmodified tree: 6 of 6.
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
const HUB = read('ar-app/hub.html');
const TMUI = read('ar-app/js/team-manager-ui.js');

/** A function of hub.html, brace-matched from its signature, strings and line comments aware. */
function fn(sig) {
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, `${sig} must be in hub.html`);
    let depth = 0, i = HUB.indexOf('{', at), inStr = null, inLine = false;
    for (; i < HUB.length; i++) {
        const c = HUB[i];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (!inStr && c === '/' && HUB[i + 1] === '/') { inLine = true; i++; continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return HUB.slice(at, i + 1);
}

const STATES = { ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' };

test('the tabs read Teams, Session, Grading, Settings', () => {
    const at = HUB.indexOf('const MC_CLASS_TABS = [');
    const block = HUB.slice(at, HUB.indexOf('];', at));
    assert.deepEqual([...block.matchAll(/\{ id: '(\w+)'/g)].map((m) => m[1]), ['teams', 'session', 'grading', 'settings']);
    assert.match(HUB, /let mcActiveSubtab = 'teams';/);
});

test('a class opens on Teams, on Session while its lesson runs, and a second click keeps the tab', () => {
    const ctx = { SESSION_STATES: STATES, currentSession: null, selected: 'HVAC', mcActiveSubtab: 'grading', mcTabChosen: true, renders: 0 };
    ctx.window = { AppState: { getSelectedClassName: () => ctx.selected, setSelectedClass: (n) => { ctx.selected = n; } } };
    ctx.AppState = ctx.window.AppState;
    ctx.mcRenderClassList = () => { ctx.renders++; };
    vm.createContext(ctx);
    vm.runInContext(fn('function mcDefaultTabFor(name) {') + '\n' + fn('function mcSelectClass(name) {'), ctx);
    ctx.currentSession = { className: 'Tourism', state: 'active' };
    assert.equal(ctx.mcDefaultTabFor('Tourism'), 'session');
    assert.equal(ctx.mcDefaultTabFor('HVAC'), 'teams');
    ctx.currentSession = { className: 'Tourism', state: 'ended' };
    assert.equal(ctx.mcDefaultTabFor('Tourism'), 'teams', 'an ended lesson is no lesson');
    ctx.mcSelectClass('HVAC');
    assert.equal(ctx.mcActiveSubtab, 'grading', 'the class already open keeps its tab');
    ctx.mcSelectClass('Tourism');
    assert.equal(ctx.mcActiveSubtab, 'teams');
    assert.equal(ctx.mcTabChosen, false);
    // A new class lands on Teams too (the dialog has set it up).
    assert.match(HUB, /\/\/ has just set its week and settings, and teams come next\.\s*mcActiveSubtab = 'teams';/);
});

test('the rail shows only while a lesson runs', () => {
    const now = Date.now();
    const ctx = { SESSION_STATES: STATES, Date, Number, currentSession: null };
    vm.createContext(ctx);
    vm.runInContext(fn('function mcAttnRailWanted() {'), ctx);
    assert.equal(ctx.mcAttnRailWanted(), false, 'no lesson');
    ctx.currentSession = { state: 'active', startTime: new Date(now - 60000).toISOString() };
    assert.equal(ctx.mcAttnRailWanted(), true);
    ctx.currentSession = { state: 'locked', lockedAt: new Date(now - 5 * 60000).toISOString() };
    assert.equal(ctx.mcAttnRailWanted(), true, 'just locked');
    ctx.currentSession = { state: 'locked', lockedAt: new Date(now - 45 * 60000).toISOString() };
    assert.equal(ctx.mcAttnRailWanted(), false, 'locked long ago');
    ctx.currentSession = { state: 'ended' };
    assert.equal(ctx.mcAttnRailWanted(), false);
});

test('open beside the class whose lesson runs, folded beside another, until the teacher chooses', () => {
    const store = new Map();
    const aside = { hidden: true, cls: new Set(), classList: null };
    aside.classList = { toggle: (c, on) => (on ? aside.cls.add(c) : aside.cls.delete(c)), contains: (c) => aside.cls.has(c) };
    const toggle = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
    const count = { textContent: '', attrs: {}, setAttribute(k) { this.attrs[k] = true; }, removeAttribute(k) { delete this.attrs[k]; } };
    const src = { textContent: '2' };
    const ctx = {
        SESSION_STATES: STATES, Date, Number, parseInt, String,
        currentSession: { className: 'Tourism', state: 'active', startTime: new Date().toISOString() },
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
        document: {
            getElementById: (id) => ({ 'mc-attn-aside': aside, 'mc-attn-toggle': toggle, 'mc-attn-toggle-count': count }[id] || null),
            querySelector: () => src,
        },
        selected: 'HVAC',
    };
    ctx.window = { AppState: { getSelectedClassName: () => ctx.selected } };
    ctx.AppState = ctx.window.AppState;
    vm.createContext(ctx);
    vm.runInContext([fn('function mcAttnRailWanted() {'), fn('function mcSyncAttnRail() {'), fn('function mcSyncAttnCount() {'),
        fn('function mcToggleAttnRail() {')].join('\n'), ctx);
    ctx.mcSyncAttnRail();
    assert.equal(aside.hidden, false, 'a lesson runs');
    assert.ok(aside.cls.has('mc-attn-folded'), 'folded beside a class whose lesson is not running');
    assert.equal(toggle.attrs['aria-expanded'], 'false');
    assert.equal(count.textContent, '2', 'the folded button keeps the count');
    assert.ok(count.attrs['data-alert'], 'and shows a card waits');
    ctx.selected = 'Tourism';
    ctx.mcSyncAttnRail();
    assert.ok(!aside.cls.has('mc-attn-folded'), 'open beside the class whose lesson runs');
    ctx.mcToggleAttnRail();
    assert.ok(aside.cls.has('mc-attn-folded'), 'the teacher folds it');
    ctx.selected = 'HVAC';
    ctx.mcSyncAttnRail();
    ctx.selected = 'Tourism';
    ctx.mcSyncAttnRail();
    assert.ok(aside.cls.has('mc-attn-folded'), 'and it stays folded, as chosen');
    ctx.currentSession = null;
    ctx.mcSyncAttnRail();
    assert.equal(aside.hidden, true, 'no lesson: no rail');
});

test('the count line counts the class\'s own students; team cards wrap in a grid', () => {
    assert.match(HUB, /hubT\('hub\.roster\.summary', '\{n\} students · \{assigned\} in teams · \{toPlace\} waiting'\)/);
    assert.match(HUB, /\.replace\('\{n\}', here\.length \+ toPlace\.length\)/);
    assert.match(HUB, /\.tm8-carousel \{\s*display: grid !important;\s*grid-template-columns: repeat\(auto-fill, minmax\(220px, 1fr\)\);/);
});

test('"Delete all teams" sits in its own menu, and every × is a 44 px target on its own row', () => {
    const toolbar = TMUI.slice(TMUI.indexOf('<div class="tm8-toolbar-actions">'), TMUI.indexOf('<!-- Teams carousel -->'));
    assert.match(toolbar, /<details class="tm8-more">[\s\S]*TeamManagerUI\.confirmDeleteAllTeams/);
    const exportAt = toolbar.indexOf('exportTeams');
    const deleteAt = toolbar.indexOf('confirmDeleteAllTeams');
    assert.ok(toolbar.lastIndexOf('<details', deleteAt) > exportAt, 'the delete is inside the menu, after Export');
    assert.equal((TMUI.match(/class="tm8-x"/g) || []).length, 2, 'the member × and the roster ×');
    assert.doesNotMatch(TMUI, /font-size:0\.95rem;line-height:1;padding:0 2px/, 'no tiny × left');
    assert.match(HUB, /\.tm8-x \{[^}]*width: 44px; height: 44px;/);
    assert.match(HUB, /\.tm8-chip \{[^}]*min-height: 44px;/);
});
