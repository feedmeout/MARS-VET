/**
 * The handover-sweep rationale attributed the un-flushed-writes
 * protection to a localStorage key nothing writes.
 *
 * MARSVET_clearStudentState's comment said "`marsvet-offline-queue` buffered
 * writes flushed only on `online`". Repo-wide, the only localStorage offline
 * write queue is FirebaseService.OFFLINE_QUEUE_KEY = 'marsvet-fb-offline-queue'
 * (analytics/firebase-service.js), which the later preserve block keeps under
 * its own comment. 'marsvet-offline-queue' is the service worker's Cache
 * Storage name; the OfflineManager localStorage queue of that name was removed
 * under an earlier fix. Anyone auditing "which un-flushed data survives a handover" from
 * the paragraph would have checked the wrong key.
 *
 * FIXED: the paragraph names the real key and marks the old one as legacy;
 * the PRESERVE entry itself is kept (an older build's leftover must never be
 * swept), so the two existing pins that seed it and assert survival stay
 * true — their comments were corrected to say why it is there.
 *
 * Fails against the unmodified tree: 1 of 3.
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
const CONFIG = read('ar-app/firebase-config.js');
const FS = read('ar-app/analytics/firebase-service.js');

test('the premise — the live queue key is marsvet-fb-offline-queue, and nothing writes the other', () => {
    assert.match(FS, /OFFLINE_QUEUE_KEY\(\) \{ return 'marsvet-fb-offline-queue'; \}/);
    const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const rel of ['ar-app/js/offline-manager.js', 'ar-app/analytics/firebase-service.js',
                       'ar-app/analytics/la-module.js', 'ar-app/app.js']) {
        assert.ok(!/setItem\('marsvet-offline-queue'/.test(code(read(rel))),
            `${rel} writes the legacy key`);
    }
});

test('the rationale names the key that actually holds un-flushed writes', () => {
    const at = CONFIG.indexOf('// Two queues are preserved');
    assert.notEqual(at, -1, 'the paragraph must still exist');
    const para = CONFIG.slice(at, CONFIG.indexOf('window.MARSVET_clearStudentState', at));
    assert.match(para, /marsvet-fb-offline-queue/, 'the real analytics queue');
    assert.match(para, /legacy/, 'and the old name is marked as such');
});

test('both keys are still in PRESERVE — the legacy one is not dropped', () => {
    const at = CONFIG.indexOf('var PRESERVE = {');
    const block = CONFIG.slice(at, CONFIG.indexOf('};', at));
    assert.match(block, /'marsvet-fb-offline-queue': 1/);
    assert.match(block, /'marsvet-offline-queue': 1/,
        'an older build\'s leftover must survive a handover');
});
