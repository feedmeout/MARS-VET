/**
 * hub.html is consistent with itself about IndexedDB persistence.
 *
 * The hub loads analytics/firebase-service.js, whose init() awaits
 * db.enablePersistence({ synchronizeTabs: true }), so every production hub load
 * DOES request persistence, and whether it takes is an ordering race. The comments
 * say so (the team-grade commit rationale and the script-tag note) and the rest of
 * the page does not reason from the opposite:
 *   - the sign-in gate's comment must not say "this page enables no Firestore
 *     persistence, so the read simply rejects when offline";
 *   - the subject-save timeout note must not say "no page in the hub enables
 *     IndexedDB persistence, so closing the tab discards the queued write";
 *   - the hub.subj.err.saveTimeout copy says the subject "may be lost" (English and
 *     Greek, fallback and table in step), not that it is lost, which may not occur.
 * Case 5 pins the premise itself (the enablePersistence call and the script tag
 * that loads it), so the comments cannot outlive the behaviour they describe.
 *
 * The other three "is lost" copies (scene publish, paper-progress grades, team
 * grade) are not covered here: the team-grade one is pinned by
 * grade-commit-timeout, and none of them sits under a comment reasoning from the
 * false claim.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource, awaitsMultiTabPersistence } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const I18N = read('ar-app/js/hub-i18n.js');
const SERVICE = read('ar-app/analytics/firebase-service.js');

const unwrap = (s) => s.replace(/^\s*\/\/\s?/gm, '').replace(/\s+/g, ' ');

test('case 1: no comment in hub.html claims the page enables no persistence', () => {
    assert.ok(!/enables no Firestore\s+(\/\/\s*)?persistence/.test(HUB));
    assert.ok(!/no page in\s+(\/\/\s*)?the hub enables IndexedDB persistence/.test(HUB));
});

test('case 2: the sign-in gate\'s comment says what the page does', () => {
    const at = HUB.indexOf('// Check if user is an activated teacher.');
    assert.notEqual(at, -1, 'the sign-in gate comment moved');
    const comment = unwrap(HUB.slice(at, HUB.indexOf('try {', at)));
    assert.match(comment, /firebase-service\.js asks for IndexedDB persistence/);
    assert.match(comment, /may lose the ordering race/);
    assert.match(comment, /can simply reject when offline/, 'the read can still reject — that part was true');
});

test('case 3: the subject-save timeout note reasons from the real side effect', () => {
    const at = HUB.indexOf("console.warn('[subjects] save timed out:', id);");
    assert.notEqual(at, -1, 'the subject-save timeout branch moved');
    const note = unwrap(HUB.slice(HUB.lastIndexOf("if (err && err.message === 'timeout') {", at), at));
    assert.match(note, /firebase-service\.js asks for IndexedDB persistence/);
    assert.match(note, /refuses it once a read has started Firestore/);
    assert.match(note, /closing the tab may discard it/, 'may — not "discards"');
});

test('case 4: the subject copy no longer asserts a loss that may not occur', () => {
    const fb = /subjT\('hub\.subj\.err\.saveTimeout', '((?:\\.|[^'\\])*)'\)/.exec(HUB);
    assert.ok(fb, 'the subject timeout copy must still go through subjT');
    assert.match(fb[1], /the subject may be lost\.$/);
    const at = I18N.indexOf("'hub.subj.err.saveTimeout':");
    assert.notEqual(at, -1);
    const entry = I18N.slice(at, at + 900);
    const en = /en: '((?:\\.|[^'\\])*)'/.exec(entry);
    assert.equal(en && en[1], fb[1], 'table English is the fallback, byte for byte');
    assert.match(entry, /el: '[^']*μπορεί να χαθεί/, 'and the Greek says "may be lost" too');
});

test('case 5 (premise): firebase-service.js asks for persistence, and the hub loads it', () => {
    assert.ok(awaitsMultiTabPersistence(SERVICE),
        'init() must still request IndexedDB persistence (MV.fb.ensure, persistence: multiTab) — the fact every corrected comment rests on');
    assert.match(HUB, /<script src="analytics\/firebase-service\.js"><\/script>/,
        'and hub.html must still load the module that requests it');
});

test('case 6 (premise): the script-tag note still records the request', () => {
    const at = HUB.indexOf('<script src="analytics/firebase-service.js"></script>');
    const note = HUB.slice(HUB.lastIndexOf('<!--', at), at);
    assert.match(note, /DOES request IndexedDB persistence/);
});
