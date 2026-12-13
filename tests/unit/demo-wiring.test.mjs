/**
 * Demo-mode wiring guard.
 *
 * The public demo (demo.html) is not a copy of the app: it serves the SAME
 * pages and scripts as production, and only swaps the Firebase backend for an
 * in-browser stand-in when the per-tab flag is set. That is what keeps the
 * demo automatically in sync with every future app change — so the wiring
 * that makes it work must never silently disappear. The tests below fail the
 * build if any link in that chain is removed.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const app = (f) => readSource(resolve(here, '..', '..', 'ar-app', f), 'utf8');

test('firebase-config swaps in the stand-in for demo tabs and sweeps residue for real ones', () => {
    const cfg = app('firebase-config.js');
    assert.ok(cfg.includes("sessionStorage.getItem('marsvet-demo-mode')"),
        'the per-tab demo flag check must stay in firebase-config.js');
    assert.ok(cfg.includes('/js/demo-mode.js'),
        'demo tabs must load the stand-in before any app script touches firebase');
    assert.ok(cfg.includes('MARSVET_clearDemoResidue'),
        'a real visit after an abandoned demo must sweep demo-written keys');
});

test('demo-mode stand-in replaces firebase and seeds a usable sandbox', () => {
    const dm = app('js/demo-mode.js');
    assert.ok(dm.includes('window.firebase = {'), 'the stand-in must replace window.firebase');
    assert.ok(dm.includes('Team Demo') && dm.includes('demo@classroom.local'),
        'the sandbox must seed a team whose roster carries the demo account (student auto-placement)');
    assert.ok(dm.includes("sessionStorage.setItem('marsvet-teacher-entered', '1')"),
        'the teacher gate marker must be set so hub/analytics open without sign-in');
    assert.ok(dm.includes('marsvet-demo-ribbon'), 'every demo page must carry the DEMO ribbon');
});

test('demo.html entry buttons set the flag and lead into the real app pages', () => {
    const d = app('demo.html');
    assert.ok(/href="index\.html"[^>]*marsvet-demo-mode/.test(d), 'student entry must set the flag');
    assert.ok(/href="hub\.html"[^>]*marsvet-demo-mode/.test(d), 'teacher entry must set the flag');
});

test('the student app honours demo mode at its two gates', () => {
    const a = appSource();
    assert.ok(a.includes('_isDemoMode()'), 'the demo-mode helper must exist');
    const week = a.slice(a.indexOf('getCurrentWeek() {'), a.indexOf('getCurrentWeek() {') + 700);
    assert.ok(week.includes('_isDemoMode'), 'demo visitors must have every week unlocked');
    // The window was 1200 bytes and broke when a comment landed above
    // the demo check (the fixed-byte-window trap, met in the wild). Bounded
    // by the NEXT method's signature instead, so prose can grow without
    // moving the goalposts.
    const enterAt = a.indexOf('enterAfterTeamSetup() {');
    const enterEnd = a.indexOf('_cacheActiveSession(live) {', enterAt);
    assert.ok(enterAt !== -1 && enterEnd > enterAt, 'both anchors must exist');
    const enter = a.slice(enterAt, enterEnd);
    assert.ok(enter.includes('_isDemoMode'), 'demo visitors must bypass the live-session lobby');
});
