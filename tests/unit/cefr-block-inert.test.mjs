/**
 * The dashboard's per-learner CEFR management block is gone.
 *
 * It was the teacher-side half of a per-learner model (a learner model, a
 * content adapter, a diagnostic quiz) that nothing under ar-app/ defines, and
 * on the shipped page it did nothing: the dashboard has no #cefr-panel and no
 * diagnostic.html exists in the hosting root. The class-level CEFR setting
 * reaches students through teacherClasses and never went through the block
 * (see cefr-header-dormant.test.mjs).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const IDX = read('ar-app/teacher-dashboard/index.html');

test('case 1: the dashboard carries no CEFR management code', () => {
    assert.ok(!/cefr/i.test(DASH), 'a CEFR reference is back in dashboard.js');
    assert.ok(!/CEFR MANAGEMENT/.test(DASH));
});

test('case 2: the demo-data section is still there', () => {
    assert.ok(DASH.includes('// ==================== DEMO DATA ===================='));
    assert.ok(DASH.includes('\n    loadDemoData() {'));
});

test('case 3: the premise holds — no panel and no diagnostic page ship', () => {
    assert.ok(!existsSync(resolve(repo, 'ar-app', 'diagnostic.html')));
    assert.ok(!IDX.includes('id="cefr-panel"'));
});
