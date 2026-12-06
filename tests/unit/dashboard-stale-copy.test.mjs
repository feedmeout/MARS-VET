/**
 * Two stale descriptions in the analytics dashboard.
 *
 * 1. Comments explained the data-loading cache and the Clear Data wipe in
 *    terms of a "10 s polling" tick, and initCharts said updateCharts
 *    "builds 3-slot arrays (one per station)" while the labels "used to only
 *    list 2". The only poll is `setInterval(loadData, 60000)` — the tryAttach
 *    comment beside it already said so — and the fix sizes BOTH the labels and
 *    the data arrays from stationsPerScenario() (2), precisely to remove the
 *    phantom third bar. A maintainer following the old comments would size
 *    buffers for a 10 s tick or reintroduce the bar.
 *
 * 2. The Research Export button title and the panel intro (EN and EL) said
 *    "the 3 database tables (Learning Analytics, Collaboration, Writing)".
 *    The panel showResearchExportPanel renders four cards — Learning
 *    Analytics, Rashomon Sharing, Session Log and the Analysis Dataset
 *    — the file the statistics run on. "Export All" bundles the first three;
 *    the fourth has its own buttons. The copy now names what is offered.
 *
 * Teacher surfaces are English-only by decision; the EL strings are kept in
 * step because the dictionary carries them.
 *
 * Fails against the unmodified tree: 4 of 5.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const TD = readFileSync(resolve(repo, 'ar-app/analytics/teacher-dashboard.html'), 'utf8');

const dict = (lang) => {
    const at = TD.indexOf(`${lang}: {`);
    assert.notEqual(at, -1, `${lang} dictionary must exist`);
    return TD.slice(at, TD.indexOf('\n            }', at));
};
const value = (src, key) => {
    const m = src.match(new RegExp(`'${key.replace(/\./g, '\\.')}': '((?:[^'\\\\]|\\\\.)*)'`));
    assert.ok(m, `${key} must be in the dictionary`);
    return m[1];
};

test('the refresh cadence in the comments is the one in the code', () => {
    assert.match(TD, /setInterval\(loadData, 60000\)/, 'the premise: a 60 s fallback poll');
    assert.ok(!/setInterval\(loadData, 10000\)/.test(TD), 'and no 10 s one');
    assert.ok(!/10 s polling/.test(TD), 'no comment may describe a 10 s polling tick');
    assert.ok(!/rehydrated by the\s*\/\/\s*10s poll/.test(TD), 'nor a 10 s rehydration');
});

test('initCharts describes the per-scenario sizing, not the 3-slot one', () => {
    const at = TD.indexOf('function initCharts() {');
    assert.notEqual(at, -1);
    const head = TD.slice(at, at + 600);
    assert.ok(!/3-slot arrays/.test(head), 'updateCharts no longer builds 3-slot arrays');
    assert.match(head, /stationsPerScenario\(\)/, 'the comment must point at the real sizing');
    // And the code it describes really does size from the station count.
    const upd = TD.slice(TD.indexOf('function updateCharts(allData) {'));
    assert.match(upd.slice(0, 800), /Array\.from\(\{ length: stations \}, \(\) => \[\]\)/);
});

test('the export button title names the four exports the panel offers', () => {
    for (const lang of ['en', 'el']) {
        const t = value(dict(lang), 'td.btn.researchExport.title');
        assert.ok(!/\b3 (database )?tables\b|οι 3 πίνακες/.test(t), `${lang}: no "3 tables"`);
        assert.ok(!/Collaboration, Writing|Συνεργασία, Γραφή/.test(t), `${lang}: no tables that do not exist`);
        assert.match(t, /Rashomon/, `${lang}: names Rashomon Sharing`);
    }
    // The static attribute the page ships before the dictionary applies.
    const attr = TD.match(/data-i18n-title="td\.btn\.researchExport\.title"\s*title="([^"]*)"/);
    assert.ok(attr, 'the button still carries a static title');
    assert.equal(attr[1], value(dict('en'), 'td.btn.researchExport.title'),
        'the static title must equal the EN dictionary value');
});

test('the panel intro counts what the panel shows', () => {
    const en = value(dict('en'), 'td.research.intro');
    const el = value(dict('el'), 'td.research.intro');
    assert.ok(!/\b3 required\b/.test(en) && !/3 απαιτούμενες/.test(el), 'no "3 required" structures');
    assert.match(en, /Analysis Dataset/, 'EN names the analysis dataset');
    assert.match(el, /Σύνολο Δεδομένων Ανάλυσης/, 'EL names the analysis dataset');
});

test('the premise — the panel really renders four cards', () => {
    const at = TD.indexOf('function showResearchExportPanel(');
    assert.notEqual(at, -1);
    const panel = TD.slice(at, at + 6000);
    for (const key of ['td.research.la.name', 'td.research.rashomon.name',
                       'td.research.sessionLog.name', 'td.research.analysis.name']) {
        assert.ok(panel.includes(`tdT('${key}')`), `${key} card`);
    }
});
