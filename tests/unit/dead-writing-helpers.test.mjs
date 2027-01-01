/**
 * Three pieces of the student app that nothing can reach are marked as legacy and
 * cannot throw or bypass the guarded exit.
 *
 *   continueAfterFeedback()  index.html ships a static #continue-btn with the
 *                            function as its onclick inside #feedback-section, but
 *                            showWritingTask empties that section on every entry
 *                            and the submit path renders its own Continue wired to
 *                            proceedAfterWriting. Were the static button to
 *                            survive, a bare currentLocationIndex++ would skip the
 *                            unfinished-report sweep, WritingTaskTimer.stop() and
 *                            the draft unsubscribe, so it delegates to
 *                            proceedAfterWriting and null-guards the section; the
 *                            markup is kept.
 *
 *   toggleResponseMode()     No caller anywhere in ar-app, and it reads
 *                            #freeform-response, an id index.html does not have
 *                            (the surface is #guided-freeform), so it is
 *                            null-guarded and marked legacy. getSentenceStarters /
 *                            insertStarter carry the same note unless the writing
 *                            supports make them live (case 4).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = appSource();
const INDEX = readSource(resolve(repo, 'ar-app/index.html'), 'utf8');
const KU = readSource(resolve(repo, 'docs/architecture/known-unknowns.md'), 'utf8');

/** A top-level `function name(…) {` block, brace-matched (no regex literals inside). */
function fnSource(name) {
    const at = APP.indexOf('\nfunction ' + name + '(');
    assert.notEqual(at, -1, `function ${name} must still exist`);
    let i = APP.indexOf('{', at);
    let depth = 0, inStr = null;
    for (; i < APP.length; i++) {
        const c = APP[i], n = APP[i + 1];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { i = APP.indexOf('\n', i); continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return APP.slice(at + 1, i + 1); }
    }
    assert.fail(`unbalanced braces extracting ${name}`);
}

function run(name, { els = {}, app = null } = {}) {
    const document_ = { getElementById: (id) => els[id] || null, querySelectorAll: () => [] };
    const window_ = { app };
    return new Function('window', 'document', fnSource(name) + `\nreturn ${name};`)(window_, document_);
}

test('case 1: continueAfterFeedback takes the guarded exit', () => {
    const calls = [];
    const app = {
        currentLocationIndex: 0,
        currentScenario: { locations: [{}, {}, {}] },
        proceedAfterWriting() { calls.push('proceed'); },
        showScreen(id) { calls.push('showScreen:' + id); },
        renderCurrentLocation() { calls.push('render'); },
        showCompletion() { calls.push('completion'); },
    };
    const section = { style: {} };
    run('continueAfterFeedback', { els: { 'feedback-section': section }, app })();
    assert.deepEqual(calls, ['proceed'], 'proceedAfterWriting owns the advance');
    assert.equal(app.currentLocationIndex, 0, 'no bare index bump');
    assert.equal(section.style.display, 'none', 'the panel is still hidden');
});

test('case 2: continueAfterFeedback survives a missing #feedback-section', () => {
    const app = { proceedAfterWriting() { app.called = true; } };
    assert.doesNotThrow(() => run('continueAfterFeedback', { app })());
    assert.equal(app.called, true);
});

test('case 3: toggleResponseMode no longer throws on the markup index.html actually has', () => {
    assert.ok(!/id="freeform-response"/.test(INDEX), 'the id it looked for still does not exist');
    const structured = { style: {} };
    const toggle = run('toggleResponseMode', { els: { 'structured-response': structured } });
    assert.doesNotThrow(() => toggle('freeform'));
    assert.equal(structured.style.display, undefined, 'and it changes nothing when the pair is incomplete');
});

test('case 4: the unused helper says so; the starter helpers are live now', () => {
    const toggleAt = APP.indexOf('\nfunction toggleResponseMode(');
    assert.match(APP.slice(toggleAt - 300, toggleAt), /Legacy: never called/,
        'the note sits in the comment above the function');
    assert.equal((APP.match(/\btoggleResponseMode\(/g) || []).length, 1, 'still no caller');
    // Updated when the writing supports shipped (the CEFR content model and
    // the two-level fade): the sentence starters and the word bank fill
    // #starter-buttons and #ws-word-bank-terms, and a chip inserts through
    // insertStarter, so the two are no longer "Legacy: unused". The pin
    // moves to the callers that make them live (tests/unit/
    // writing-supports-fade.test.mjs runs them).
    const starters = APP.slice(APP.indexOf('    getSentenceStarters() {'), APP.indexOf('    insertStarter(starter, hintType'));
    assert.doesNotMatch(starters, /Legacy: unused/);
    assert.match(APP, /const starters = features\.sentenceStartersOffered !== false \? this\.getSentenceStarters\(\) : \[\];/,
        'the supports read the starters');
    assert.match(APP, /this\.insertStarter\(entry\.term, 'word_bank'\)/, 'a word-bank chip inserts through it');
    assert.match(APP, /this\.insertStarter\(starter, 'sentence_starter'\)/, 'a starter chip too');
});

test('case 5: the in-page AR camera screen is annotated as unreachable, not presented as live', () => {
    assert.equal((APP.match(/\bpopulateARContent\(/g) || []).length, 1, 'definition only');
    assert.ok(!/showScreen\(\s*['"]ar-camera-screen['"]\s*\)/.test(APP), 'nothing shows the screen');
    const head = APP.slice(APP.lastIndexOf('\n', APP.indexOf('\nfunction populateARContent(') - 1) - 400,
                           APP.indexOf('\nfunction populateARContent('));
    assert.match(head, /Legacy: unreachable/);
});

test('case 6: the known-unknowns entry records the traced answer', () => {
    assert.ok(!/was not exhaustively traced/.test(KU), 'the open question is closed');
    assert.match(KU, /populateARContent has no caller/);
});
