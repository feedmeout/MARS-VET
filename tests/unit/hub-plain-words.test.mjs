/**
 * Plain words on the teacher hub's ordinary screens; research terms stay
 * behind Research mode (review/REPORT.md, decisions 15 and 24, and the user
 * test of 2 Dec 2026, B6).
 *
 * What was wrong: a Greek vocational teacher met "CEFR level", "Deliberation
 * time before group decisions", "Subject / Track", "Specialization", "Story &
 * Content Editor", "LA Dashboard", "Scaffolding" and "Week 0" on screens a
 * teacher uses every week; the browser tab read "MARS-VET Hub - Complete
 * System Overview"; Grading said "Location: 1" for a station; the print kit's
 * Information options said "(asymmetric)" and "(symmetric)" in the ordinary
 * view; and the Greek print kit sent the teacher to hub labels that do not
 * exist on screen ("Οι τάξεις μου → Βαθμολόγηση": the hub is in English).
 *
 * How it was seen: the user test (sessions/p2-greek-teacher, p6-expert-desktop
 * p6-10, p6-16, p6-20) and the decisions 15 and 24 of the demo fix.
 *
 * The fix: one plain name per thing, in hub-i18n.js and at every call site's
 * fallback: "English level (CEFR)", "Discussion time before a team decision",
 * "Subject", "Scenario editor", "Learning analytics", "Open live lesson",
 * "Writing help", "Training", "Station", "MARS-VET · Teacher hub". The print
 * kit's Information options read "Role-divided" and "Shared" in the ordinary
 * view and keep "(asymmetric)" and "(symmetric)" in research mode. The Greek
 * kit names the hub's English labels. Research-only panels (Data Collection,
 * Research Conditions) keep their terms.
 *
 * Fails against the unmodified tree: 5 of 5.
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

function fn(sig) {
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, `${sig} must still be in hub.html`);
    let depth = 0, i = HUB.indexOf('{', at), inStr = null;
    for (; i < HUB.length; i++) {
        const c = HUB[i];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return HUB.slice(at, i + 1);
}

const PLAIN = {
    'hub.docTitle': 'MARS-VET · Teacher hub',
    'hub.mc.modal.track': 'Subject',
    'hub.mc.modal.cefr': 'English level (CEFR)',
    'hub.mc.settings.cefrHdr': 'English level (CEFR)',
    'hub.mc.modal.delib': 'Discussion time before a team decision',
    'hub.mc.settings.delibHdr': 'Discussion time before a team decision',
    'hub.ce.title': 'Scenario editor',
    'hub.cl.subtab.scenarios': 'Scenario editor',
    'hub.ce.f.specialization': 'Subject',
    'hub.an.subtab.dashboard': 'Learning analytics',
    'hub.mc.session.openDashboard': 'Open live lesson',
    'hub.mc.grading.lblLocation': 'Station:',
    'hub.mc.cls.week0': 'Training',
    'hub.mc.modal.week.0': 'Training',
    'hub.mc.session.training': 'Training',
    'hub.ce.s5.scaffolding': 'Writing help templates',
};

// Panels shown only in research mode keep the study's terms.
const RESEARCH_ONLY = /^hub\.(an\.data\.|help\.rc\.)/;
// Not rendered anywhere any more (the Overview tab was removed); the
// Scenario editor's own "Location" fields name a scene's place, not a station.
const NOT_ON_SCREEN = new Set(['hub.overview.stat.specializations', 'hub.ce.edit.locationLabel']);

test('each thing has its plain name, in English and Greek', () => {
    const map = table();
    for (const [key, en] of Object.entries(PLAIN)) {
        assert.equal(map[key] && map[key].en, en, key);
        assert.ok(map[key].el && /[Ͱ-Ͽ]/.test(map[key].el), `${key} has Greek`);
    }
});

test('no ordinary screen keeps the research or developer term', () => {
    const map = table();
    const left = Object.entries(map)
        .filter(([k]) => !RESEARCH_ONLY.test(k) && !NOT_ON_SCREEN.has(k))
        .filter(([, v]) => /\bWeek 0\b|Specialization|Subject \/ Track|Deliberation time|^CEFR level|LA Dashboard|Story & Content Editor|[Ss]caffold|Complete System Overview|^Location:$/.test(v.en || ''))
        .map(([k, v]) => `${k}: ${v.en}`);
    assert.deepEqual(left, []);
    // The fallbacks at the call sites say the same as the table.
    for (const [key, en] of Object.entries(PLAIN)) {
        const calls = [...HUB.matchAll(new RegExp(`hubT\\('${key.replace(/\./g, '\\.')}', '([^']*)'\\)`, 'g'))].map((m) => m[1]);
        const attrs = [...HUB.matchAll(new RegExp(`data-i18n="${key.replace(/\./g, '\\.')}"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1].trim());
        assert.ok(calls.length + attrs.length > 0, `${key} is on a screen`);
        for (const t of calls.concat(attrs)) assert.equal(t, en, `${key} fallback`);
    }
    assert.match(HUB, /<title data-i18n="hub\.docTitle">MARS-VET · Teacher hub<\/title>/);
});

test('the print kit\'s Information options: plain in the ordinary view, the study\'s terms in research mode', () => {
    assert.match(HUB, /<option value="ASYMMETRIC" selected data-pm-mech="asym">Role-divided — private evidence per role<\/option>/);
    assert.match(HUB, /<option value="SYMMETRIC" data-pm-mech="sym">Shared — same evidence for every role<\/option>/);
    const map = table();
    const options = [{ attr: 'asym', textContent: '' }, { attr: 'sym', textContent: '' }];
    let research = false;
    const ctx = {
        hubT: (k, fallback) => (map[k] && map[k].en) || fallback,
        document: {
            body: { classList: { contains: (c) => c === 'mv-research-mode' && research } },
            querySelectorAll: () => options.map((o) => ({ getAttribute: () => o.attr, get textContent() { return o.textContent; }, set textContent(v) { o.textContent = v; } })),
        },
        window: {},
    };
    vm.createContext(ctx);
    vm.runInContext(fn('function pmApplyMechLabels() {') + ';window.apply = pmApplyMechLabels;', ctx);
    ctx.window.apply();
    assert.deepEqual(options.map((o) => o.textContent), ['Role-divided — private evidence per role', 'Shared — same evidence for every role']);
    research = true;
    ctx.window.apply();
    assert.deepEqual(options.map((o) => o.textContent), ['Role-divided (asymmetric) — private evidence per role', 'Shared (symmetric) — same evidence for every role']);
    // It follows the switch: the body's class is watched.
    assert.match(HUB, /new MutationObserver\(pmApplyMechLabels\)\.observe\(document\.body, \{ attributes: true, attributeFilter: \['class'\] \}\)/);
});

test('Grading names the station, and counts one word as a word', () => {
    assert.match(HUB, /\$\{hubT\('hub\.mc\.grading\.lblLocation', 'Station:'\)\} \$\{loc\}/);
    assert.match(HUB, /\$\{wc === 1 \? hubT\('hub\.mc\.grading\.word', 'word'\) : hubT\('hub\.mc\.grading\.words', 'words'\)\}/);
});

test('the Greek print kit names the hub\'s labels as they appear on screen', () => {
    // The hub is in Greek too since 2 Dec 2026, so the Greek kit sends the
    // teacher to the Greek tabs, «Οι τάξεις μου → Βαθμολόγηση», as hub-i18n.js
    // names them. (While the hub was English-only the Greek kit said
    // "My Classes → Grading".)
    assert.doesNotMatch(HUB, /στον κόμβο \(My Classes → Grading\)/);
    assert.equal((HUB.match(/στον χώρο εκπαιδευτικού \(Οι τάξεις μου → Βαθμολόγηση\)/g) || []).length, 2);
    const t = table();
    assert.equal(t['hub.nav.myClasses'].el, 'Οι τάξεις μου');
    assert.equal(t['hub.mc.tab.grading'].el, 'Βαθμολόγηση');
});
