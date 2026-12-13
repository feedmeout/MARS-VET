/**
 * The PAPER arm's in-lesson instrument, on two axes the AR arm already
 * had covered.
 *
 * 1. OFFLINE. Every AR student page is precached by the service worker, and so
 *    is research-questionnaire.html — the fix added it precisely so a student can
 *    answer on a dead network, because it queues locally and flushes on
 *    reconnect. paper-survey.html does exactly the same queue-and-flush, and
 *    was in neither the precache nor the optional list; nor was the component
 *    that draws it. Every OTHER dependency of the page was already cached, so
 *    the gap was an oversight rather than a decision. Consequence in a Greek VET
 *    classroom with no signal: the AR arm keeps collecting and the paper arm's
 *    only process measure (paper_micro_surveys — the turn-balance and
 *    info-sharing proxies) silently stops.
 *
 * 2. SCALE POLARITY. The Q2 stem is "How much did you speak during this
 *    activity?" — it carries no direction. The per-point verbal anchors were
 *    the only thing establishing that 1 means "Very little" and 5 means "A
 *    lot", and below 480px all five were display:none, leaving five bare
 *    numbers. A student could as easily read 1 as most. `speakingAmount` is
 *    the paper arm's self-report turn-balance proxy, so responses given
 *    against an unanchored scale are not the same measurement as responses
 *    given against an anchored one — and both end up in one variable.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const SW = read('ar-app/sw.js');
const PAGE = read('ar-app/paper-survey.html');
const COMP = read('ar-app/components/paper-micro-survey.js');

const cached = (path) => SW.includes(`'${path}'`);

test('the paper kiosk and its component are precached', () => {
    assert.ok(cached('/paper-survey.html'),
        'the paper arm cannot collect anything offline without its page');
    assert.ok(cached('/components/paper-micro-survey.js'),
        'the page renders nothing without the component that draws the survey');
});

test('every local dependency of the paper kiosk is precached', () => {
    // The page is useless offline if any one of its scripts 404s, so check
    // them all rather than just the two that were missing.
    const deps = [...PAGE.matchAll(/(?:src|href)="(?!https?:)([^"]+)"/g)]
        .map((m) => m[1])
        .filter((d) => !d.startsWith('#') && !d.startsWith('data:'));
    const missing = [...new Set(deps)]
        .map((d) => '/' + d.replace(/^\.\//, '').replace(/^\//, ''))
        .filter((p) => !cached(p));
    assert.deepEqual(missing, [], 'these paper-kiosk dependencies are not precached');
});

test('the paper arm is not offline-disadvantaged against the AR arm', () => {
    // The parity statement, as a test: if the AR student pages are cached,
    // the paper arm's equivalent must be too.
    const arStudentPages = ['/index.html', '/scene-viewer.html', '/student-progress.html',
                            '/research-questionnaire.html'];
    for (const p of arStudentPages) {
        assert.ok(cached(p), `${p} is an AR-arm student page and should be cached`);
    }
    assert.ok(cached('/paper-survey.html'),
        'the AR arm collects offline; the paper arm must be able to as well');
});

test('the narrow-screen Likert keeps its endpoint anchors', () => {
    const mq = COMP.slice(COMP.indexOf('@media (max-width: 480px)'));
    const block = mq.slice(0, mq.indexOf('\n        `'));
    assert.match(block,
        /\.likert-option:not\(:first-child\):not\(:last-child\) \.likert-label \{\s*display: none;/,
        'only the MIDDLE anchors may be hidden — the ends carry the polarity');
    assert.doesNotMatch(block, /^\s*\.likert-label \{\s*display: none;/m,
        'hiding every anchor leaves an unpolarised 1-5');
});

test('the anchors exist to be shown, and the stem still needs them', () => {
    // If the stem ever states the direction itself, hiding the anchors stops
    // being a measurement problem — the test should then be revisited rather
    // than silently kept.
    for (const key of ['scale1', 'scale2', 'scale3', 'scale4', 'scale5']) {
        assert.match(COMP, new RegExp(key + ":\\s*'[^']+'"), `${key} must be authored`);
    }
    const q2 = COMP.match(/q2:\s*'([^']+)'/);
    assert.ok(q2, 'the Q2 stem must exist');
    assert.doesNotMatch(q2[1], /1\s*=|5\s*=/,
        'the stem does not state the scale direction, so the anchors carry it');
    // Both languages, since the anchors are the whole point.
    const greek = COMP.match(/scale1:\s*'([^']*[Ͱ-Ͽ][^']*)'/);
    assert.ok(greek, 'the EL anchors must exist — this is a Greek classroom');
});

test('the Likert row is a five-point scale with a numeric label per point', () => {
    assert.match(COMP, /\[1, 2, 3, 4, 5\]\.map/, 'five points');
    assert.match(COMP, /<span class="likert-number">\$\{n\}<\/span>/,
        'the number is always visible, whatever happens to the words');
    assert.match(COMP, /<span class="likert-label">\$\{this\.t\('scale' \+ n\)\}<\/span>/);
});
