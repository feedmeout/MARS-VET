/**
 * PX glitch 3: a number typed into "Teams" went back to 1.
 *
 * Seen in the PX usability run (T1, "two teams of four"): the first visit to
 * a class's Teams tab paints the panel from the local team cache, then
 * mcRenderTeamsSubtab's once-per-class cloud hydration
 * (TeamManager.refreshClassTeamsFromCloud) resolves and draws the panel
 * again. On classroom Wi-Fi that is seconds later, and a participant who had
 * already typed "2" into "Teams" saw it reset to 1; "Create Teams" then made
 * one team. The e2e task run had to wait for __mcTeamsHydrating to clear
 * before it typed.
 *
 * The hydration redraw now carries the typed count, and its focus, into the
 * redrawn panel. The test runs the real mcRenderTeamsSubtab from hub.html
 * against a stub DOM whose TeamManagerUI.renderTeacherPanel replaces the
 * input exactly as the real one does (a fresh <input value="1">).
 *
 * Fails against the unmodified tree: 2 of 3.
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
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');

/** A function, brace-matched from its signature, strings and comments aware. */
function fn(src, sig) {
    const at = src.indexOf(sig);
    if (at === -1) return null;
    let depth = 0, i = at + sig.length - 1, inStr = null, inLine = false, inBlock = false;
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
    assert.equal(depth, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1);
}

/**
 * The Teams tab of one class, first visit. Returns the hub function, the
 * stub document, and the resolver of the pending cloud hydration.
 */
function teamsTab() {
    const els = new Map();
    const document = {
        activeElement: null,
        getElementById: (id) => els.get(id) || null,
    };
    const input = () => {
        const el = { value: '1', focus() { document.activeElement = el; } };
        return el;
    };
    els.set('mc-teams-container', { innerHTML: '' });
    let resolveHydration;
    const ctx = {
        document,
        console: { log() {}, warn() {}, error() {} },
        hubT: (k, f) => f,
        mcReconcileClassCondition() {},
        mcMaybeSeedSandboxTeam() {},
        AppState: {
            getSelectedClassName: () => 'Tourism 2B',
            getSelectedClassSpecId: () => 'C01',
        },
        TeamManager: {
            refreshClassTeamsFromCloud: () => new Promise(r => { resolveHydration = r; }),
        },
        TeamManagerUI: {
            // Every paint replaces the panel's markup, so the old input
            // (and what was typed in it) is gone and a default one is drawn.
            renderTeacherPanel() {
                if (document.activeElement === els.get('tm-team-count')) document.activeElement = null;
                els.set('tm-team-count', input());
            },
        },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(fn(HUB, 'function mcRenderTeamsSubtab() {') + '\nwindow.mcRenderTeamsSubtab = mcRenderTeamsSubtab;', ctx);
    return { ctx, document, hydrate: async () => { resolveHydration(); await new Promise(r => setImmediate(r)); } };
}

test('a count typed before the cloud answers survives the redraw', async () => {
    const { ctx, document, hydrate } = teamsTab();
    ctx.mcRenderTeamsSubtab();
    assert.equal(ctx.__mcTeamsHydrating, 'C01', 'the first visit starts the cloud hydration');
    document.getElementById('tm-team-count').value = '2';
    await hydrate();
    assert.equal(ctx.__mcTeamsHydrating, null, 'the hydration finished and redrew the panel');
    assert.equal(document.getElementById('tm-team-count').value, '2');
});

test('the count keeps its focus across the redraw', async () => {
    const { ctx, document, hydrate } = teamsTab();
    ctx.mcRenderTeamsSubtab();
    const typed = document.getElementById('tm-team-count');
    typed.focus();
    typed.value = '3';
    await hydrate();
    const now = document.getElementById('tm-team-count');
    assert.notEqual(now, typed, 'the input was redrawn');
    assert.equal(document.activeElement, now, 'the teacher can keep typing');
    assert.equal(now.value, '3');
});

test('an untouched count stays at the default 1', async () => {
    const { ctx, document, hydrate } = teamsTab();
    ctx.mcRenderTeamsSubtab();
    await hydrate();
    assert.equal(document.getElementById('tm-team-count').value, '1');
    assert.equal(document.activeElement, null, 'focus is not moved into an input nobody was using');
});
