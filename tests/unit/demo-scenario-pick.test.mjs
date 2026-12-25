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
    return { cls, draw, full, stories: ctx.SCENARIOS_DATA, ctx };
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

// Found 25 Dec 2026, following one class through six weeks: a teacher who only picks the
// next story here and presses Start leaves the class on its week. The roles belong to the
// week, so every student was put back in last week's role (the others read "taken by a
// teammate"), and the session documents of all six lessons said week 1, which the export
// reads as full writing support. The Session tab now says so, and moves the class.
// Fails against the unmodified tree: 3 of 3.
function noteWorld() {
    const w = world();
    const p = { textContent: '' }, button = { textContent: '' };
    const note = { hidden: true, dataset: {}, querySelector: (q) => (q === 'p' ? p : button) };
    const get = w.ctx.document.getElementById;
    w.ctx.document.getElementById = (id) => (id === 'mc-session-week-note' ? note : get(id));
    return Object.assign(w, { note, p, button });
}

test('a story of a later week says that the class is still on its own, and offers the move', () => {
    const w = noteWorld();
    const tab = w.draw();
    assert.equal(w.note.hidden, true, 'the class’s own week needs no line');
    tab.pick('t2');
    assert.equal(w.note.hidden, false);
    assert.match(w.p.textContent, /on Week 1, .*their roles of Week 1\. Move the class to Week 2/);
    assert.equal(w.button.textContent, 'Move the class to Week 2');
    tab.pick('h1');
    assert.equal(w.note.hidden, true);
});

test('a repeat of an earlier week and the training story stay without the line', () => {
    const w = noteWorld();
    w.cls.week = 2;
    const tab = w.draw();
    for (const id of ['h1', 'w0', 'h2', '']) { tab.pick(id); assert.equal(w.note.hidden, true, id); }
    w.cls.week = 0;
    w.draw().pick('h1');
    assert.equal(w.note.hidden, false, 'from the training to Week 1');
    assert.match(w.p.textContent, /on Training, .*Week 1 first/);
});

test('the button moves the class and keeps the story of another sector and the timer', async () => {
    const w = noteWorld();
    const said = [], els = {
        'mc-session-scenario-select': { value: 't2' }, 'mc-session-autolock': { value: '90' },
        'mc-start-session-btn': { focus: () => said.push('focus') },
    };
    const get = w.ctx.document.getElementById;
    w.ctx.document.getElementById = (id) => els[id] || get(id);
    Object.assign(w.ctx, {
        AppState: { getSelectedClassName: () => 'Class A' },
        mcSettingsUpdateWeek: async (n) => { if (n !== 6) w.cls.week = n; },
        mcRenderSessionSubtab: () => { els['mc-session-autolock'] = { value: '45' }; w.tab = w.draw(); },
        mcShowSessionMessage: (m) => said.push(m),
    });
    vm.runInContext(fn(HUB, 'mcSessionMoveWeek'), w.ctx);
    w.draw().pick('t2');
    await w.ctx.mcSessionMoveWeek();
    assert.equal(w.cls.week, 2);
    assert.equal(w.tab.select.value, 't2', 'not the class’s own sector’s story of that week');
    assert.equal(w.note.hidden, true);
    assert.equal(els['mc-session-autolock'].value, '90');
    assert.deepEqual(said, ['Set to Week 2', 'focus']);
    w.note.dataset.week = '6';                       // the save fails: nothing is redrawn
    await w.ctx.mcSessionMoveWeek();
    assert.equal(said.length, 2);
});
