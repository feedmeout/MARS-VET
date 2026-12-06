/**
 * The Session tab's clock and print link, and Help's first lesson (user test
 * of 2 Dec 2026: B7, B8, p6-07, p6-45).
 *
 * What was wrong: the live session card said "Duration: 15 min" beside
 * "Auto-lock in 75 min", two clocks that read as disagreeing, and printed the
 * start time in the browser's language ("5:34:25 μ.μ." in the English hub).
 * Printing was five steps away under Content Library, and nothing on the
 * Session tab led there. Help opened on the Research mode switch and described
 * only the students' side: no first-lesson steps.
 *
 * How it was seen: the user test (p2-greek-teacher "Nothing on the tab about
 * printing", p5-teacher-phone "Duration 15 min next to Auto-lock in 75 min",
 * p6 "Help starts with the Research mode checkbox").
 *
 * The fix: one clock line, "Running 15 min · locks automatically at 18:30",
 * times in 24-hour HH:MM. "Print materials for the lesson" on the Session tab
 * opens Print Materials on the printed station kits, preset to the class's
 * scenario for its week (the running lesson's, if any; a library scenario's
 * lighter entry from week 4) and to the Information that matches the class
 * (its research arm, else its own setting). Help starts with "Your first
 * lesson in 5 steps", each step one press from the screen it names; Research
 * mode comes below it.
 *
 * Fails against the unmodified tree: 4 of 4.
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

function table() {
    const ctx = {
        document: { addEventListener() {}, readyState: 'complete', querySelectorAll: () => [], querySelector: () => null, documentElement: {} },
        localStorage: { getItem: () => null, setItem() {} },
        console: { log() {}, warn() {}, error() {} },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/hub-i18n.js'), ctx);
    return ctx.HubI18n.map;
}

test('the live session card has one clock line, in 24-hour time', () => {
    assert.doesNotMatch(HUB, /hubT\('hub\.mc\.session\.autolockIn'/, 'no "Auto-lock in N min" beside the duration');
    assert.doesNotMatch(HUB, /hubT\('hub\.mc\.session\.lblDuration'/);
    assert.match(HUB, /let clockLine = hubT\('hub\.mc\.session\.running', 'Running \{n\} min'\)\.replace\('\{n\}', Math\.max\(0, elapsed\)\);/);
    assert.match(HUB, /clockLine \+= ' · ' \+ hubT\('hub\.mc\.session\.locksAt', 'locks automatically at \{time\}'\)\.replace\('\{time\}', hhmm\(lockAt\)\);/);
    assert.match(HUB, /\$\{hubT\('hub\.mc\.session\.lblStarted', 'Started:'\)\} \$\{hhmm\(startTime\)\}/);
    assert.doesNotMatch(HUB, /startTime\.toLocaleTimeString\(\)/);
    const hhmm = new Function('d', HUB.match(/const hhmm = \(d\) => ([^;]+);/)[1].replace(/^/, 'return '));
    assert.equal(hhmm(new Date(2026, 11, 2, 18, 5)), '18:05');
    assert.equal(hhmm(new Date(2026, 11, 2, 9, 30)), '09:30');
});

test('"Print materials for the lesson" opens the kit preset to the class', () => {
    assert.match(HUB, /<button type="button" class="btn btn-outline" id="mc-session-print-btn" onclick="mcOpenPrintForClass\(\)"/);
    const scenario = (id, extra = {}) => ({ value: JSON.stringify(Object.assign({ id }, extra)) });
    const list = { value: '', options: [{ value: '' }, scenario('tourism-03'), scenario('tourism-04'), scenario('lib-1'), scenario('lib-1', { printLevel: 'low' })] };
    const mech = { value: 'ASYMMETRIC' };
    const note = { textContent: '', hidden: true };
    const calls = [];
    const ctx = {
        SESSION_STATES: { ENDED: 'ended' }, JSON,
        currentSession: null,
        cls: { name: 'Tourism 2B', week: 4, infoMode: 'shared' },
        pins: {},
        document: {
            getElementById: (id) => ({ 'cards-scenario-select': list, 'print-mech-select': mech, 'cards-preset-note': note,
                'mc-session-scenario-select': { value: 'tourism-04' } }[id] || null),
            querySelector: () => ({}),
        },
        hubT: (k, f) => f,
        gotoTab: (t) => calls.push('tab:' + t),
        clSwitchSubtab: (t) => calls.push('sub:' + t),
        switchMaterialsTab: (t) => calls.push('mat:' + t),
        pmSyncPrintButtons: () => calls.push('sync'),
        populateCardsScenarioDropdown: () => {},
    };
    ctx.mcClassRecord = () => ctx.cls;
    ctx.getConditionAssignments = () => ctx.pins;
    ctx.window = { AppState: { getSelectedClassName: () => 'Tourism 2B' } };
    ctx.AppState = ctx.window.AppState;
    vm.createContext(ctx);
    vm.runInContext(fn('function mcOpenPrintForClass() {'), ctx);

    ctx.mcOpenPrintForClass();
    assert.deepEqual(calls.slice(0, 3), ['tab:content-library', 'sub:instructional-materials', 'mat:cards-section']);
    assert.equal(JSON.parse(list.value).id, 'tourism-04', 'the scenario the Session tab offers for the week');
    assert.ok(calls.includes('sync'), 'the print buttons follow the choice');
    assert.equal(mech.value, 'SYMMETRIC', 'a class on Shared information prints the shared kit');
    assert.equal(note.hidden, false);
    assert.match(note.textContent, /^Set for Tourism 2B: /);

    // A running lesson's scenario wins; a library scenario from week 4 takes its lighter entry.
    ctx.currentSession = { className: 'Tourism 2B', state: 'active', scenarioId: 'lib-1' };
    ctx.mcOpenPrintForClass();
    assert.deepEqual(JSON.parse(list.value), { id: 'lib-1', printLevel: 'low' });
    ctx.cls.week = 2;
    ctx.mcOpenPrintForClass();
    assert.deepEqual(JSON.parse(list.value), { id: 'lib-1' });

    // A class in a research arm prints its arm's kit, whatever its own setting.
    ctx.pins = { 'Tourism 2B': { condition: 'PAPER_ASYMMETRIC' } };
    ctx.mcOpenPrintForClass();
    assert.equal(mech.value, 'ASYMMETRIC');
    ctx.pins = { 'Tourism 2B': { condition: 'PAPER_SYMMETRIC' } };
    ctx.cls.infoMode = 'role';
    ctx.mcOpenPrintForClass();
    assert.equal(mech.value, 'SYMMETRIC');
});

test('Help starts with the first lesson in five steps, each one press from its screen', () => {
    const help = HUB.slice(HUB.indexOf('<div id="help" class="tab-content">'), HUB.indexOf('<div class="section-card mv-research-only">', HUB.indexOf('<div id="help" class="tab-content">')));
    const steps = help.indexOf('id="help-first-lesson"');
    const research = help.indexOf('id="help-research-mode-toggle"');
    assert.ok(steps !== -1 && research !== -1 && steps < research, 'the steps come before Research mode');
    const go = [...help.matchAll(/onclick="mcHelpGo\('([\w-]+)'\)"/g)].map((m) => m[1]);
    assert.deepEqual(go, ['new-class', 'teams', 'settings', 'print', 'session']);
    // Every step's words are in the table, in English (as on screen) and Greek.
    const map = table();
    assert.equal(map['hub.help.first.title'].en, 'Your first lesson in 5 steps');
    for (const m of help.matchAll(/data-i18n="(hub\.help\.first\.[\w.]+)">([^<]+)</g)) {
        assert.equal(map[m[1]] && map[m[1]].en, m[2], m[1]);
        assert.ok(/[Ͱ-Ͽ]/.test(map[m[1]].el), m[1] + ' has Greek');
    }
});

test('a Help step opens the screen it names', () => {
    const calls = [];
    const ctx = {
        selected: null,
        classes: [{ name: 'verification' }, { name: 'HVAC 2B' }],
        gotoTab: (t) => calls.push('tab:' + t),
        mcV2OpenCreateClassModal: () => calls.push('new-class'),
        mcIsVerificationClass: (c) => c.name === 'verification',
        mcOpenPrintForClass: () => calls.push('print'),
        mcV2ShowTab: (t) => calls.push('show:' + t),
        document: { getElementById: () => null },
    };
    ctx.getClasses = () => ctx.classes;
    ctx.mcSelectClass = (n) => { ctx.selected = n; calls.push('select:' + n); };
    ctx.window = { AppState: { getSelectedClassName: () => ctx.selected } };
    ctx.AppState = ctx.window.AppState;
    vm.createContext(ctx);
    vm.runInContext(fn('function mcHelpGo(step) {'), ctx);
    ctx.mcHelpGo('new-class');
    assert.deepEqual(calls.splice(0), ['tab:my-classes', 'new-class']);
    ctx.mcHelpGo('teams');
    assert.deepEqual(calls.splice(0), ['tab:my-classes', 'select:HVAC 2B', 'show:teams'], 'the first class, none chosen yet');
    ctx.mcHelpGo('print');
    assert.deepEqual(calls.splice(0), ['tab:my-classes', 'print']);
    ctx.mcHelpGo('session');
    assert.deepEqual(calls.splice(0), ['tab:my-classes', 'show:session']);
});
