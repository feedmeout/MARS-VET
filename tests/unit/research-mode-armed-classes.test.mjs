/**
 * Decisions 8 and 9 of review/REPORT.md.
 *
 * 8. Research mode turns on by itself for a teacher with a class in a research
 *    arm: the study controls show from the first page load on any browser,
 *    without the switch. Everybody else keeps the switch. Display only.
 * 9. Analytics > Data Collection and the Print Materials "Paper micro-survey"
 *    line sit behind research mode too.
 *
 * Before: research mode was only ever the switch (Help, a class's Settings),
 * kept per browser, so a study teacher on a new browser saw the ordinary view
 * until they found it; Data Collection and the micro-survey showed to every
 * teacher.
 *
 * Fails against the unmodified tree: 6 of 7.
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
const HUB = readFileSync(resolve(here, '..', '..', 'ar-app/hub.html'), 'utf8');

/** A function declaration from hub.html, whole (braces balanced, strings skipped). */
function fnSrc(signature) {
    const start = HUB.indexOf(signature);
    if (start === -1) return null;
    const open = HUB.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < HUB.length; i++) {
        const c = HUB[i], n = HUB[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return HUB.slice(start, i + 1);
}

/** The hub's research-mode functions over a fake page; `pins` is the class->pin map. */
function hub(pins, { on = false } = {}) {
    const store = new Map(on ? [['mvet-research-mode', '1']] : []);
    const classes = new Set(on ? ['mv-research-mode'] : []);
    const ctx = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        document: {
            body: { classList: {
                contains: (c) => classes.has(c),
                toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
            } },
            getElementById: () => null,
            querySelectorAll: () => [],
            querySelector: () => null,
        },
        window: {},
        CONDITION_LABELS: { AR_ASYMMETRIC: 1, AR_SYMMETRIC: 1, PAPER_ASYMMETRIC: 1, PAPER_SYMMETRIC: 1 },
        getConditionAssignments: () => pins,
    };
    vm.createContext(ctx);
    for (const sig of ['function mcResearchModeOn() {', 'function mcSetResearchMode(on) {', 'function mcResearchModeForArmedClasses() {']) {
        const src = fnSrc(sig);
        assert.ok(src, sig + ' not found');
        vm.runInContext(src, ctx);
    }
    return { run: () => vm.runInContext('mcResearchModeForArmedClasses()', ctx), store, classes };
}

test('a class in a research arm turns research mode on, and keeps it for the next load', () => {
    const h = hub({ 'Class 3B': { condition: 'AR_ASYMMETRIC' } });
    assert.equal(h.run(), true);
    assert.ok(h.classes.has('mv-research-mode'), 'the controls show now');
    assert.equal(h.store.get('mvet-research-mode'), '1', 'and paint at once on the next load');
});

test('a teacher with no armed class keeps the switch: nothing changes', () => {
    const h = hub({ 'Demo': { condition: '' }, 'Old': { condition: 'NOT_AN_ARM' } });
    assert.equal(h.run(), false);
    assert.ok(!h.classes.has('mv-research-mode'));
    assert.ok(!h.store.has('mvet-research-mode'));
});

test('research mode switched on by hand stays on without an armed class', () => {
    const h = hub({}, { on: true });
    h.run();
    assert.ok(h.classes.has('mv-research-mode'), 'never switched off by the check');
});

test('it runs when the pins arrive: after the sign-in hydration and on a later pin', () => {
    const watch = fnSrc('const watchConditionPins = () => {') || '';
    assert.ok(watch, 'watchConditionPins not found');
    const calls = watch.split('window.mcResearchModeForArmedClasses();').length - 1;
    assert.equal(calls, 2, 'once as the listener attaches (after hydration), once when a pin changes');
});

test('Data Collection is research mode only: its sub-tab and its pane', () => {
    assert.match(HUB, /<button class="data-tab-btn mv-research-only" onclick="ahSwitchSubtab\('data', this\)"/);
    assert.match(HUB, /<div id="data" class="ah-subtab-content mv-research-only"/);
    assert.doesNotMatch(HUB, /full data collection inventory/, 'the ordinary intro no longer promises it');
});

test('switching research mode off leaves an open Data Collection for the LA Dashboard', () => {
    assert.match(fnSrc('function mcSetResearchMode(on) {'), /if \(!on\) \{[\s\S]*?data-ah-tab="data"[\s\S]*?ahSwitchSubtab\('analytics'\)/);
});

test('the Paper micro-survey line is research mode only', () => {
    const at = HUB.indexOf('data-i18n="hub.pm.survey.label"');
    const open = HUB.lastIndexOf('<div', at);
    assert.match(HUB.slice(open, at), /^<div class="mv-research-only"/);
});
