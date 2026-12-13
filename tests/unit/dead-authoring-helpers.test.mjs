/**
 * Three authoring helpers in hub.html are marked as unreachable, not presented as
 * live.
 *
 *   createNewScenario()          "Create a new scenario from scratch": no button,
 *                                handler or script calls it and it is not exported
 *                                on window. It resets only the name/description
 *                                fields and two lists, so wiring it as-is would
 *                                carry the previously loaded scenario's characters,
 *                                scenes, collaboration and writing-task forms into
 *                                the "new" one on save.
 *   loadTemplate(templateId)     "Load a story template": never called; its
 *                                genre/tone/hook/conflict/stakes fields have no
 *                                form elements. window.currentTemplate is written
 *                                ("for later use") and read nowhere.
 *   refreshAutoExpandTextareas() Never called, and its removeEventListener passes a
 *                                fresh arrow function that was never registered, so
 *                                each call would stack another listener.
 *
 * A grep over ar-app/, tests/ and docs/ finds only the definitions (and, for the
 * first two, doc mentions). The comments say so, per the convention "no dead code
 * presented as live, no comment describing behaviour the code does not have".
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, isInlinedPageScript } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');
const DOC = read('docs/architecture/10-i18n-content.md');

const code = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function appSources() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (['node_modules', 'vendor'].includes(name)) continue;
            const p = join(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else if (/\.(html|js)$/.test(name) && !isInlinedPageScript(p)) out.push(readSource(p, 'utf8'));
        }
    };
    walk(resolve(repo, 'ar-app'));
    return code(out.join('\n'));
}

/** The comment lines immediately above a function signature. */
function headerAbove(sig) {
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    const lines = HUB.slice(0, at).split('\n');
    lines.pop();   // the signature's own (partial) line
    const out = [];
    for (let i = lines.length - 1; i >= 0 && /^\s*\/\//.test(lines[i]); i--) out.unshift(lines[i]);
    return out.join('\n');
}

const SRC = appSources();
const callers = (name) => (SRC.match(new RegExp(name + '\\(', 'g')) || []).length;

test('the broken textarea re-initialiser is gone', () => {
    assert.ok(!/refreshAutoExpandTextareas/.test(SRC), 'still defined (or now referenced) somewhere in ar-app');
    // The initialiser it duplicated is untouched.
    assert.match(code(HUB), /function initAutoExpandTextareas\(\)/);
});

test('the premise — nothing calls createNewScenario or loadTemplate', () => {
    // If the test fails they have been wired: update their headers (drop the
    // NOT WIRED notes) and the two assertions below.
    assert.equal(callers('createNewScenario'), 1, 'the definition only');
    assert.equal(callers('loadTemplate'), 1, 'the definition only');
    assert.ok(!/window\.createNewScenario|window\.loadTemplate\b/.test(SRC));
});

test('createNewScenario says it is not wired, and what wiring it needs', () => {
    const h = headerAbove('function createNewScenario() {');
    assert.match(h, /NOT WIRED/);
    assert.match(h, /saveScenarioToFirebase reads those forms/, 'the cross-contamination a wiring would inherit');
});

test('loadTemplate says it is not wired', () => {
    const h = headerAbove('function loadTemplate(templateId) {');
    assert.match(h, /NOT WIRED/);
    assert.match(h, /known-unknowns\.md/, 'and points at the open decision rather than settling it');
    assert.match(code(HUB), /function loadTemplate\(templateId\)/, 'kept, not deleted');
});

test('window.currentTemplate is no longer described as "for later use"', () => {
    const at = HUB.indexOf('window.currentTemplate = template;');
    assert.notEqual(at, -1, 'the write is gone — the doc section on it needs re-deciding');
    const above = HUB.slice(HUB.lastIndexOf('\n\n', at), at);
    assert.ok(!/for later use/.test(above));
    assert.match(above, /nothing in the page reads it/);
    // The premise: still nothing reads it.
    assert.ok(!/[^.]currentTemplate\b(?!\s*=)/.test(SRC.replace(/window\.currentTemplate = (template|null);/g, '')),
        'something reads window.currentTemplate now — the comment is stale the other way');
});

test('the content doc cites the helpers by name and states they are unwired', () => {
    assert.ok(!/`:15472`|hub\.html:13760/.test(DOC), 'stale line-number citations');
    assert.match(DOC, /createNewScenario\(\)`[^\n]*\n[^\n]*not wired to any control/);
    assert.match(DOC, /no call site invokes it/);
});

test('createNewScenario itself is intact', () => {
    const src = code(HUB);
    const at = src.indexOf('function createNewScenario() {');
    const fn = src.slice(at, src.indexOf('async function loadScenarioForEdit()', at));
    assert.match(fn, /id: 'custom-' \+ Date\.now\(\)/);
    assert.match(fn, /renderVocabEditList\(\);/);
});
