/**
 * The Session tab's scenario dropdown keeps the teacher's pick for its week.
 *
 * A scenario the teacher picks is kept when the tab is drawn again (class switch,
 * tab switch), but only for the week it was picked in. Once the class moves to
 * another week the field pre-selects that week's scenario again, so a pick made
 * last week can never start this week's session by accident. A line under the field
 * names the whole choice ("Sector · Week N · Title").
 *
 * Runs the real mcV2FillScenarioSelect from hub.html over a small catalogue.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn } from './source.mjs';

const HUB = hubSource();

function world() {
    const cls = { name: 'Class A', week: 1, track: 'hvac' };
    const el = (tag) => ({ tag, value: '', textContent: '', label: '', children: [], appendChild(c) { this.children.push(c); } });
    const full = el('div');
    const ctx = {
        SCENARIOS_DATA: {
            'hvac-refrigeration': { scenarios: [
                { id: 'w0', week: 0, name: { en: 'Training' } },
                { id: 'h1', week: 1, name: { en: 'Heat One' } },
                { id: 'h2', week: 2, name: { en: 'Heat Two' } }] },
            tourism: { scenarios: [
                { id: 'w0', week: 0, name: { en: 'Training' } },
                { id: 't1', week: 1, name: { en: 'Tour One' } },
                { id: 't2', week: 2, name: { en: 'Tour Two' } }] },
        },
        SubjectsRegistry: {
            get: (k) => ({ 'hvac-refrigeration': 1, tourism: 1 })[k] ? {} : null,
            labelFor: (k) => ({ 'hvac-refrigeration': 'HVAC & Refrigeration', tourism: 'Tourism & Hospitality' })[k],
        },
        HubI18n: { getLanguage: () => 'en' },
        hubT: (k, fallback) => fallback,
        scenarioLibraryLabel: () => null,
        scenarioSubjectLabel: () => '',
        getClasses: () => [cls],
        document: { createElement: el, getElementById: (id) => (id === 'mc-session-scenario-full' ? full : null) },
        Object, Array, Set, Number, String,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext([
        fn(HUB, 'mcClassRecord'),
        fn(HUB, 'mcClassSubjectId'),
        'var _mcScenarioChoice = Object.create(null);',
        fn(HUB, 'mcV2FillScenarioSelect'),
    ].join('\n'), ctx);
    // One drawing of the Session tab: a fresh select, as the tab builds.
    const draw = () => {
        const select = el('select');
        Object.defineProperty(select, 'innerHTML', { set() { select.children = []; }, get() { return ''; } });
        ctx.mcV2FillScenarioSelect(select, 'Class A');
        return { select, pick(id) { select.value = id; select.onchange(); }, fill: () => ctx.mcV2FillScenarioSelect(select, 'Class A') };
    };
    return { cls, draw, full, stories: ctx.SCENARIOS_DATA };
}

test('a pick is kept across redraws for the week it was made in', () => {
    const w = world();
    let tab = w.draw();
    assert.equal(tab.select.value, 'h1', 'the week’s scenario from the class’s own sector');
    tab.pick('t1');
    tab = w.draw();                                  // class switch and back
    assert.equal(tab.select.value, 't1', 'the teacher’s pick is kept');
});

test('a pick made in one week is dropped when the class moves to another week', () => {
    const w = world();
    w.draw().pick('t1');
    w.cls.week = 2;                                  // Settings → Curriculum week
    const tab = w.draw();
    assert.equal(tab.select.value, 'h2', 'the new week’s scenario, not last week’s pick');
});

test('the same list filled again, once the teacher’s own stories are in: they are offered, and a pick stays', () => {
    const w = world();
    const tab = w.draw();
    tab.pick('t1');
    w.stories['hvac-refrigeration'].scenarios.push({ id: 'custom-mine', week: 1, name: { en: 'Our kitchen' } });
    tab.fill();
    assert.equal(tab.select.value, 't1');
    assert.ok(tab.select.children.some((g) => g.children.some((o) => o.value === 'custom-mine')));
    tab.pick('custom-mine');
    assert.equal(w.full.textContent, 'HVAC & Refrigeration · Week 1 · Our kitchen');
});

test('choosing the placeholder forgets the pick', () => {
    const w = world();
    const tab = w.draw();
    tab.pick('t1');
    tab.pick('');
    assert.equal(w.draw().select.value, 'h1');
});

test('the line under the field names the whole choice', () => {
    const w = world();
    const tab = w.draw();
    assert.equal(w.full.textContent, 'HVAC & Refrigeration · Week 1 · Heat One');
    tab.pick('t2');
    assert.equal(w.full.textContent, 'Tourism & Hospitality · Week 2 · Tour Two');
    tab.pick('w0');
    // Week 0 reads "Training"; the fixture's scenario is itself
    // titled "Training".
    assert.equal(w.full.textContent, 'Training · Training', 'training has no sector');
});
