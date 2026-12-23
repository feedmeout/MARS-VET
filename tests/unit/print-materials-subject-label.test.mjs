/**
 * Print Materials names the Tourism subject the way the rest of the hub does.
 *
 * The Physical Cards scenario list reads "Tourism & Hospitality - Week 4: ..." like the
 * New class dialog ("Tourism & Hospitality"), not "Tourism & Hospitality Management".
 * scenarioSubjectLabel resolves a subject through the subjects registry only when
 * scenario.specialization is a registry id, which holds for custom scenarios; the
 * built-ins carry an older display string there ("Tourism & Hospitality Management"), so
 * scenarioSubjectLabel names a built-in by the SCENARIOS_DATA bucket it sits in (the
 * bucket keys are the registry's built-in ids) when it sits in exactly one. Week 0, which
 * is in every bucket, keeps "Onboarding" (the list itself names it "Training", decision
 * 15). The test loads the real scenario files and subjects-registry.js, runs the real
 * scenarioSubjectLabel and populateCardsScenarioDropdown from hub.html, and checks the
 * scenario data, which printed sheets and exports read, is not changed.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, fn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();

/** The hub's scenario data, subjects registry and Print Materials list. */
function hub() {
    // The list holds optgroups of options (decision 24):
    // `options` reads them flat, each with the label of its group.
    const select = {
        children: [],
        set innerHTML(first) { this.children = [{ value: '', textContent: first }]; },
        appendChild(o) { this.children.push(o); },
        get options() {
            return this.children.flatMap((c) => (c.children ? c.children.map((o) => Object.assign(o, { group: c.label })) : [c]));
        },
        get value() { return (this.options.find((o) => o.selected) || this.options[0] || { value: '' }).value; },
        set value(v) { this.options.forEach((o) => { o.selected = o.value === v; }); },
    };
    const did = [];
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
        // What the printed set on the screen does after the list is filled.
        pmPrintChanged: () => did.push('made again'),
        pmSyncPrintButtons: () => did.push('stays'),
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js',
        'ar-app/js/subjects-registry.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    vm.runInContext([
        fn(HUB, 'scenarioSubjectLabel'),
        fn(HUB, 'scenarioLibraryLabel'),
        fn(HUB, 'hubScenarioName'),
        fn(HUB, 'populateCardsScenarioDropdown'),
        'window.scenarioSubjectLabel = scenarioSubjectLabel;',
        'window.populateCardsScenarioDropdown = populateCardsScenarioDropdown;',
    ].join('\n'), ctx);
    return { ctx, select, did };
}
const real = (select) => select.options.filter((o) => o.value);

const byWeek = (ctx, bucket, week) => ctx.SCENARIOS_DATA[bucket].scenarios.find(s => s.week === week);

test('the Print Materials list names Tourism as the New class dialog does', () => {
    const { ctx, select } = hub();
    ctx.populateCardsScenarioDropdown();
    const name = ctx.SubjectsRegistry.labelFor('tourism', 'en');
    assert.equal(name, 'Tourism & Hospitality', 'the registry name the New class dialog shows');
    // The subject names the option's group and
    // the option reads "Week 4 · Title", as on the Session tab.
    const week4 = select.options.find(o => o.textContent === 'Week 4 · The Season Handover: Summer to Winter Transition');
    assert.ok(week4, select.options.map(o => o.group + ' / ' + o.textContent).join('\n'));
    assert.equal(week4.group, name);
    assert.ok(!real(select).some(o => /Hospitality Management/.test(o.group + o.textContent)), 'no group or option keeps the old subject string');
});

test('the chosen story stays chosen when the list is filled again, also once the teacher’s own copy is in its place', () => {
    const { ctx, select } = hub();
    ctx.populateCardsScenarioDropdown();
    const picked = real(select).filter((o) => JSON.parse(o.value).id === 'tourism-x1');
    assert.equal(picked.length, 2, 'a library scenario has an entry for each level');
    for (const { value } of [picked[1], real(select).find((o) => JSON.parse(o.value).id === 'tourism-04')]) {
        const { id, printLevel } = JSON.parse(value);
        select.value = value;
        ctx.SCENARIOS_DATA.tourism.scenarios = ctx.SCENARIOS_DATA.tourism.scenarios.map((s) => (s.id === id ? { ...s, ownerUid: 't' } : s));
        ctx.populateCardsScenarioDropdown();
        const chosen = select.options.filter((o) => o.selected).map((o) => JSON.parse(o.value));
        assert.deepEqual(chosen.map((s) => [s.id, s.printLevel, s.ownerUid]), [[id, printLevel, 't']]);
    }
});

test('the printed set on the screen follows its story: made again with another text, gone with the story', () => {
    // The pages of the old text stayed, and Print printed them.
    const { ctx, select, did } = hub();
    const fill = () => { did.length = 0; ctx.populateCardsScenarioDropdown(); return did.join(); };
    const stories = ctx.SCENARIOS_DATA.tourism.scenarios;
    assert.equal(fill(), 'stays', 'no story chosen');
    select.value = real(select).find((o) => JSON.parse(o.value).id === 'tourism-04').value;
    assert.equal(fill(), 'stays', 'the same story, the same text');
    ctx.SCENARIOS_DATA.tourism.scenarios = stories.map((s) => (s.id === 'tourism-03' ? { ...s, name: 'New name' } : s));
    assert.equal(fill(), 'stays', 'another story changed');
    ctx.SCENARIOS_DATA.tourism.scenarios = stories.map((s) => (s.id === 'tourism-04' ? { ...s, name: 'New name' } : s));
    assert.equal(fill(), 'made again', 'this one changed');
    ctx.SCENARIOS_DATA.tourism.scenarios = stories.filter((s) => s.id !== 'tourism-04');
    assert.equal(fill(), 'made again', 'this one is gone');
    assert.equal(select.value, '', 'and nothing is chosen');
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
    const option = real(select).find(o => JSON.parse(o.value).id === sc.id);
    assert.equal(JSON.parse(option.value).specialization, 'Tourism & Hospitality Management',
        'the kit is built from the option value, which still carries the scenario as authored');
});
