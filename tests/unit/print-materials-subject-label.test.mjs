/**
 * PX glitch 5: Print Materials named the Tourism subject differently from
 * the rest of the hub.
 *
 * Seen in the PX usability run (T6, "printable station kit"): the Physical
 * Cards scenario list reads "Tourism & Hospitality Management - Week 4: …"
 * while the New class dialog the participant used in T1 says "Tourism &
 * Hospitality". scenarioSubjectLabel resolved a subject through the subjects
 * registry only when scenario.specialization was a registry id, which holds
 * for custom scenarios; the built-ins carry an older display string there
 * ("Tourism & Hospitality Management"), and that string was printed as is.
 *
 * scenarioSubjectLabel now names a built-in by the SCENARIOS_DATA bucket it
 * sits in (the bucket keys are the registry's built-in ids) when it sits in
 * exactly one, so Week 0, which is in every bucket, keeps "Onboarding" (the
 * list itself names it "Training" since 2 Dec 2026, decision 15). The
 * test loads the real scenario files and subjects-registry.js, runs the real
 * scenarioSubjectLabel and populateCardsScenarioDropdown from hub.html, and
 * checks the scenario data, which printed sheets and exports read, is not
 * changed.
 *
 * Fails against the unmodified tree: 2 of 4.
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

/** The hub's scenario data, subjects registry and Print Materials list. */
function hub() {
    // The list holds optgroups of options since 2 Dec 2026 (decision 24):
    // `options` reads them flat, each with the label of its group.
    const select = {
        innerHTML: '', children: [],
        appendChild(o) { this.children.push(o); },
        get options() {
            return this.children.flatMap((c) => (c.children ? c.children.map((o) => Object.assign(o, { group: c.label })) : [c]));
        },
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: {
            getElementById: (id) => (id === 'cards-scenario-select' ? select : null),
            createElement: (tag) => (tag === 'optgroup'
                ? { label: '', children: [], appendChild(o) { this.children.push(o); } }
                : { value: '', textContent: '' }),
        },
        HubI18n: { getLanguage: () => 'en' },
        // The hub's key lookup, as the list's library label calls it.
        hubT: (key, fallback) => fallback,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js',
        'ar-app/js/subjects-registry.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    vm.runInContext([
        fn(HUB, 'function scenarioSubjectLabel(scenario) {'),
        fn(HUB, 'function scenarioLibraryLabel(scenario) {'),
        fn(HUB, 'function hubScenarioName(scenario) {'),
        fn(HUB, 'function populateCardsScenarioDropdown() {'),
        'window.scenarioSubjectLabel = scenarioSubjectLabel;',
        'window.populateCardsScenarioDropdown = populateCardsScenarioDropdown;',
    ].join('\n'), ctx);
    return { ctx, select };
}

const byWeek = (ctx, bucket, week) => ctx.SCENARIOS_DATA[bucket].scenarios.find(s => s.week === week);

test('the Print Materials list names Tourism as the New class dialog does', () => {
    const { ctx, select } = hub();
    ctx.populateCardsScenarioDropdown();
    const name = ctx.SubjectsRegistry.labelFor('tourism', 'en');
    assert.equal(name, 'Tourism & Hospitality', 'the registry name the New class dialog shows');
    // Since 2 Dec 2026 (decision 24) the subject names the option's group and
    // the option reads "Week 4 · Title", as on the Session tab.
    const week4 = select.options.find(o => o.textContent === 'Week 4 · The Season Handover: Summer to Winter Transition');
    assert.ok(week4, select.options.map(o => o.group + ' / ' + o.textContent).join('\n'));
    assert.equal(week4.group, name);
    assert.ok(!select.options.some(o => /Hospitality Management/.test(o.group + o.textContent)), 'no group or option keeps the old subject string');
});

test('every built-in subject label is the registry name', () => {
    const { ctx } = hub();
    for (const bucket of ['tourism', 'hvac-refrigeration']) {
        const sc = byWeek(ctx, bucket, 4);
        assert.equal(ctx.scenarioSubjectLabel(sc), ctx.SubjectsRegistry.labelFor(bucket, 'en'), bucket);
    }
});

test('Week 0, in every bucket, and a custom subject keep their labels', () => {
    const { ctx } = hub();
    const week0 = byWeek(ctx, 'tourism', 0);
    assert.ok(week0, 'the training scenario sits in the Tourism bucket');
    assert.ok(byWeek(ctx, 'hvac-refrigeration', 0), 'and in the HVAC bucket');
    assert.equal(ctx.scenarioSubjectLabel(week0), week0.specialization);
    // A custom scenario carries its registry id; the story wizard passes no id.
    assert.equal(ctx.scenarioSubjectLabel({ specialization: 'tourism' }), 'Tourism & Hospitality');
    assert.equal(ctx.scenarioSubjectLabel({ specialization: 'Somewhere else' }), 'Somewhere else');
});

test('the scenario data printed sheets and exports read is unchanged', () => {
    const { ctx, select } = hub();
    ctx.populateCardsScenarioDropdown();
    const sc = byWeek(ctx, 'tourism', 4);
    assert.equal(sc.specialization, 'Tourism & Hospitality Management');
    const option = select.options.find(o => JSON.parse(o.value).id === sc.id);
    assert.equal(JSON.parse(option.value).specialization, 'Tourism & Hospitality Management',
        'the kit is built from the option value, which still carries the scenario as authored');
});
