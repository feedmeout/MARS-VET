/**
 * Week 0 is "Training" on every ordinary screen, and Print Materials names a
 * scenario "Week 4 · Title" as the Session tab does (review/REPORT.md,
 * decisions 15 and 24).
 *
 * What was wrong: the training scenario was "Week 0" in the class badge
 * ("W0"), the New class dialog and Settings ("Week 0 (training)"), the Session
 * list ("Week 0 · The Ministry of Augmentation"), Grading and the paper log,
 * "Onboarding - Week 0: …" in Print Materials and "TRAIN" in Subjects. Print
 * Materials named every other scenario its own way too: "Tourism &
 * Hospitality - Week 4: The Season Handover: …", one flat list, where the
 * Session tab says "Week 4 · The Season Handover: …" under the subject.
 *
 * How it was seen: the user test of 2 Dec 2026 (p6-16 "Week 0 unexplained",
 * p6-20 "Week 0 = TRAIN / Onboarding / Training; three scenario label
 * formats"; p1 "Week 0 · The Ministry of Augmentation ??").
 *
 * The fix: "Training" for Week 0 everywhere a teacher reads it (the scenario's
 * own title stays "The Ministry of Augmentation"), and one list shape for
 * Print Materials: Training, then each subject's weeks as "Week N · Title",
 * then the Library as "Subject · Title", each in its group.
 *
 * Fails against the unmodified tree: 3 of 3.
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

/** The hub's scenarios, subjects and the two list builders, with the hub's English. */
function world() {
    const map = table();
    const select = {
        innerHTML: '', children: [], appendChild(o) { this.children.push(o); },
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
        hubT: (k, fallback) => (map[k] && map[k].en) || fallback,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js', 'ar-app/js/subjects-registry.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    vm.runInContext([
        fn('function scenarioSubjectLabel(scenario) {'), fn('function scenarioLibraryLabel(scenario) {'), fn('function hubScenarioName(scenario) {'),
        fn('function populateCardsScenarioDropdown() {'), fn('function mcScenarioDisplayName(id) {'),
        'window.populate = populateCardsScenarioDropdown; window.displayName = mcScenarioDisplayName;',
    ].join('\n'), ctx);
    return { ctx, select, map };
}

test('Week 0 reads "Training" in the class badge, the lists and the hub\'s table', () => {
    const { ctx, map } = world();
    assert.equal(ctx.window.displayName('week0-ministry-01'), 'Training · The Ministry of Augmentation');
    assert.equal(ctx.window.displayName('tourism-04'), 'Week 4 · The Season Handover: Summer to Winter Transition');
    for (const key of ['hub.mc.cls.week0', 'hub.mc.modal.week.0', 'hub.pp.week0', 'hub.subj.trainingChip', 'hub.mc.session.training']) {
        assert.equal(map[key].en, 'Training', key);
    }
    // The class badge: "Training", not "W0".
    const badge = vm.runInContext(fn('function mcClassWeekBadge(cls, opts) {') + ';mcClassWeekBadge',
        vm.createContext({ hubT: (k, f) => (map[k] && map[k].en) || f, mcIsSandboxClass: () => false, String, Number }));
    assert.match(badge({ name: 'Class A', week: 0 }), /aria-label="Training"[^>]*>Training<\/span>$/);
    assert.match(badge({ name: 'Class A', week: 4 }), /aria-label="Week 4"[^>]*>W4<\/span>$/);
});

test('Print Materials groups its scenarios and names them as the Session tab does', () => {
    const { ctx, select } = world();
    ctx.window.populate();
    const groups = select.children.filter((c) => c.children);
    assert.deepEqual(groups.map((g) => g.label), ['Training', 'HVAC & Refrigeration', 'Tourism & Hospitality', 'Library']);
    assert.deepEqual(groups[0].children.map((o) => o.textContent), ['Training · The Ministry of Augmentation']);
    assert.ok(groups[2].children.some((o) => o.textContent === 'Week 4 · The Season Handover: Summer to Winter Transition'));
    for (const g of groups.slice(1, 3)) {
        assert.deepEqual(g.children.map((o) => Number(/^Week (\d) · /.exec(o.textContent)[1])), [1, 2, 3, 4, 5, 6], g.label + ': in week order');
    }
    const all = groups.flatMap((g) => g.children.map((o) => o.textContent));
    assert.ok(!all.some((t) => / - Week | - Library|Onboarding|Week 0/.test(t)), all.join('\n'));
    // Every option still carries the scenario as authored: the kit is built from it.
    const w4 = groups[2].children.find((o) => o.textContent.startsWith('Week 4'));
    assert.equal(JSON.parse(w4.value).id, 'tourism-04');
});

test('the Session tab\'s Training option and the other Week 0 texts say "Training"', () => {
    assert.match(HUB, /training\.push\(\{ id: s\.id, text: `\$\{hubT\('hub\.mc\.session\.training', 'Training'\)\} · \$\{title\(s\)\}` \}\);/);
    assert.match(HUB, /<option value="0" data-i18n="hub\.mc\.modal\.week\.0">Training<\/option>/);
    assert.match(HUB, /hubT\('hub\.mc\.grading\.trainingNote', 'Training reports are not listed: the training scenario is excluded from all scoring\.'\)/);
});
