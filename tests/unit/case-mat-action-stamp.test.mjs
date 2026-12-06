/**
 * The printed report sheet stamped a hard-coded English "ACTION" on the
 * Greek kit.
 *
 *     ${filebar(skin, i, 'ACTION')}
 *
 * Every other label on the case mats goes through L() over CM_LABELS, which
 * carries an EN/EL pair per key, and the kit language comes from the Print
 * language control — so a teacher printing Greek got Greek everywhere except
 * the one student-facing stamp. It was the only untranslated chrome string
 * on the kit (the MARS-VET brand on the role card is a name, not a label).
 *
 * The fix adds `action` to CM_LABELS and routes the stamp through L(), like
 * the "SITUATION" / "EVIDENCE" labels beside it.
 *
 * Deliberately NOT changed: the two other filebar call sites, which stamp the
 * location's own (already bilingual) name.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3 (3 of 4).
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');

/** The real CM_LABELS table, evaluated. */
function labels() {
    const start = HUB.indexOf('const CM_LABELS = {');
    assert.notEqual(start, -1, 'CM_LABELS must still exist');
    const open = HUB.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < HUB.length; i++) {
        const c = HUB[i], next = HUB[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, 'CM_LABELS braces did not balance');
    return new Function(`${HUB.slice(start, i + 1)}; return CM_LABELS;`)();
}

const generate = () => {
    const at = HUB.indexOf('function generateCaseMats(');
    assert.notEqual(at, -1);
    return HUB.slice(at, HUB.indexOf('\n        }\n', at));
};

test('1. CM_LABELS carries the stamp in both kit languages', () => {
    const L = labels();
    assert.ok(L.action, 'an `action` label');
    assert.equal(L.action.en, 'ACTION', 'the English stamp is unchanged');
    assert.match(L.action.el, /^[Ͱ-Ͽ\s]+$/, 'and the Greek is Greek');
});

test('2. the report sheet stamps through L(), not a literal', () => {
    const src = generate();
    assert.match(src, /filebar\(skin, i, L\('action'\)\)/);
    assert.doesNotMatch(src, /filebar\([^)]*'ACTION'\)/, 'no hard-coded English stamp remains');
});

test('3. the same L() resolves it to Greek for a Greek kit', () => {
    // The real resolver line, over the real table.
    const CM_LABELS = labels();
    const m = /const L = \(k\) => (\(CM_LABELS\[k\][^\n]*);/.exec(HUB);
    assert.ok(m, 'the L resolver must keep its shape');
    const resolve = (cardLang) => new Function('CM_LABELS', 'cardLang', 'k', `return ${m[1]};`)(CM_LABELS, cardLang, 'action');
    assert.equal(resolve('en'), 'ACTION');
    assert.notEqual(resolve('el'), 'ACTION', 'a Greek kit no longer prints an English stamp');
    assert.equal(resolve('el'), CM_LABELS.action.el);
});

test('4. the other two filebar sites still stamp the location name', () => {
    const src = generate();
    assert.equal((src.match(/filebar\(skin, i, tl\(location\.name\)\)/g) || []).length, 2);
});
