/**
 * The supersede path does not say "Ended the previous live session" for an update that never landed.
 *
 * The publish batch decides whether the earlier lesson ended.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource, fn } from './source.mjs';
import { startLesson } from './session-start.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const I18N = read('ar-app/js/hub-i18n.js');

const never = () => new Promise(() => {});

function supersedeSource() {
    return fn(HUB, 'startClassSession');
}

async function supersede(options) {
    const { p, messages, published } = startLesson(options);
    const out = await Promise.race([
        p.then(() => ({ completed: published.length === 1 })),
        new Promise((r) => setTimeout(() => r('hung'), 1500)),
    ]);
    return { out, messages: messages.filter(m => /previous live session/.test(m.msg)) };
}

const ENDED = /Ended the previous live session/;
const UNCONFIRMED = /Could not confirm the previous live session for B2 was ended/;

test('case 1: an update that never settles is NOT reported as "Ended"', async () => {
    const { out, messages } = await supersede({ update: never });
    assert.deepEqual(out, { completed: true }, 'the flow still carries on to the publish');
    assert.ok(!messages.some((m) => ENDED.test(m.msg)), 'the prior doc is still ACTIVE on the server');
    const honest = messages.find((m) => UNCONFIRMED.test(m.msg));
    assert.ok(honest, 'the teacher is told the end was not confirmed');
    assert.equal(honest.kind, 'error', 'an error interrupts — the teacher is about to walk away');
    assert.match(honest.msg, /students may still be able to join and submit/i, 'what the CLASS can do right now');
});

test('case 2: an update that REJECTS is seen too', async () => {
    const { messages } = await supersede({ update: () => Promise.reject(new Error('permission-denied')) });
    assert.ok(!messages.some((m) => ENDED.test(m.msg)));
    assert.ok(messages.some((m) => UNCONFIRMED.test(m.msg) && m.kind === 'error'));
});

test('case 3 (preserved): an update that lands still says "Ended …" as info', async () => {
    const patches = [];
    const { messages } = await supersede({ update: async (p) => { patches.push(p); } });
    assert.equal(patches.length, 1);
    assert.equal(patches[0].endedReason, 'superseded-by-other-class');
    assert.deepEqual(messages.map((m) => [ENDED.test(m.msg), m.kind]), [[true, 'info']]);
});

test('case 4 (preserved): with no cloud configured the local slot is all there is', async () => {
    const { messages } = await supersede({ update: never, db: null });
    assert.deepEqual(messages.map((m) => [ENDED.test(m.msg), m.kind]), [[true, 'info']]);
});

test('case 5: the honest copy is in the shared table, English byte-for-byte, and in Greek', () => {
    const src = supersedeSource();
    const call = /hubT\('hub\.mc\.session\.endedPriorUnconfirmed',\s*'((?:\\.|[^'\\])*)'\)/.exec(src);
    assert.ok(call, 'the unconfirmed message must go through hubT');
    const at = I18N.indexOf("'hub.mc.session.endedPriorUnconfirmed':");
    assert.notEqual(at, -1, 'key must be defined in hub-i18n.js');
    const entry = I18N.slice(at, at + 900);
    const en = /en: '((?:\\.|[^'\\])*)'/.exec(entry);
    assert.ok(en && en[1] === call[1], 'the table\'s English is the call site\'s fallback');
    assert.match(entry, /el: '[^']*[Ͱ-Ͽ]/, 'and it carries Greek');
    assert.match(en[1], /\{name\}/, 'it names the class');
});

test('case 6: the supersede update no longer hides a rejection behind an inner catch', () => {
    const src = supersedeSource();
    const at = src.indexOf("endedReason: 'superseded-by-other-class'");
    assert.notEqual(at, -1);
    const stmt = src.slice(src.lastIndexOf('batch.update(', at));
    assert.ok(!/\.catch\(\(\) => \{\}\)/.test(stmt), 'a real rejection must reach the outcome tracking');
    assert.match(stmt, /await _sessionWrite\([\s\S]*return batch.commit\(\)/);
    assert.match(fn(HUB, '_sessionWrite'), /, HUB_SAVE_TIMEOUT_MS\);/, 'still on the shared budget');
});
