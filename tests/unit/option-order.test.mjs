/**
 * js/option-order.js: a clue's answer options in a fixed, shuffled order.
 *
 * What was wrong (user test of 3 Dec 2026): the scene configs list the right
 * option first, at all 144 cloze steps and at 135 of 144 judgements, and the
 * findings card showed them in that order, so always tapping the first
 * button scored.
 *
 * Now the card shows each clue's options in the order permutation(count, key)
 * gives, key = [scenarioId, locationId, clueId, part].join('|') with part
 * 'cloze' or 'call'; FNV-1a 32-bit over the key's UTF-16 code units seeds
 * mulberry32, which drives a Fisher-Yates shuffle. The answers are still
 * logged by authored index. The golden values below pin the recipe, so any
 * copy (the printed kit) can be checked against it.
 *
 * Run via:  cd tests && node --test unit/option-order.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const require = createRequire(import.meta.url);
const O = require(resolve(repo, 'ar-app/js/option-order.js'));
const SV = readFileSync(resolve(repo, 'ar-app/scene-viewer.html'), 'utf8');

function scenes() {
    const ctx = { window: {}, console: { log() {}, warn() {} } };
    vm.createContext(ctx);
    const dir = resolve(repo, 'ar-app/js/ar-scenes');
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) {
        vm.runInContext(readFileSync(resolve(dir, f), 'utf8'), ctx, { filename: f });
    }
    // One entry per station (each config registers under its index and its id).
    const out = new Map();
    for (const sid of Object.keys(ctx.window.AR_SCENES)) {
        for (const sc of Object.values(ctx.window.AR_SCENES[sid])) {
            if (sc && sc.visuals) out.set(sc.scenarioId + '|' + sc.locationId, sc);
        }
    }
    return [...out.values()];
}

test('the recipe: FNV-1a 32-bit test vectors and golden orders', () => {
    assert.equal(O.fnv1a(''), 0x811c9dc5);
    assert.equal(O.fnv1a('a'), 0xe40c292c);
    assert.equal(O.fnv1a('foobar'), 0xbf9cf968);
    assert.equal(O.key('week0-ministry-01', 'calibration_office', 'inspectors_clipboard', 'cloze'),
        'week0-ministry-01|calibration_office|inspectors_clipboard|cloze');
    assert.deepEqual(O.permutation(3, 'week0-ministry-01|calibration_office|inspectors_clipboard|cloze'), [1, 2, 0]);
    assert.deepEqual(O.permutation(2, 'week0-ministry-01|calibration_office|inspectors_clipboard|call'), [0, 1]);
});

test('the same key gives the same order; every order is a permutation', () => {
    for (const k of ['a|b|c|cloze', 'hvac-refrigeration-01|walk_in_cooler|door_ajar|call', '']) {
        for (const n of [0, 1, 2, 3, 5]) {
            const p = O.permutation(n, k);
            assert.deepEqual(O.permutation(n, k), p, 'deterministic');
            assert.deepEqual([...p].sort((x, y) => x - y), Array.from({ length: n }, (_, i) => i), 'a permutation');
        }
    }
    const list = ['right', 'wrong a', 'wrong b'];
    const shown = O.apply(list, 'x|y|z|cloze');
    assert.deepEqual(shown, O.permutation(3, 'x|y|z|cloze').map((i) => list[i]));
    assert.deepEqual(list, ['right', 'wrong a', 'wrong b'], 'apply leaves the list as authored');
});

test('the shipped clues: orders differ across clues, and the right option is no longer always first', () => {
    let cloze = 0, clozeFirst = 0, call = 0, callFirst = 0;
    const orders = new Set();
    for (const sc of scenes()) {
        for (const [id, v] of Object.entries(sc.visuals)) {
            if (v.note && v.note.options) {
                const p = O.permutation(v.note.options.length, O.key(sc.scenarioId, sc.locationId, id, 'cloze'));
                orders.add(p.join(','));
                cloze++;
                if (v.note.options[p[0]].ok) clozeFirst++;
            }
            if (v.judge && v.judge.opts) {
                const p = O.permutation(v.judge.opts.length, O.key(sc.scenarioId, sc.locationId, id, 'call'));
                call++;
                if (v.judge.opts[p[0]].ok) callFirst++;
            }
        }
    }
    assert.ok(cloze >= 144 && call >= 144, 'every cloze and judgement in the scene configs');
    assert.ok(orders.size >= 4, 'clues get different orders, found ' + orders.size);
    // Authored: right word first at 144 of 144, right call first at 135 of
    // 144. Shuffled (3 Dec 2026): 50 of 144 and 78 of 144, about the 1 in 3
    // and 1 in 2 of chance; a new scene moves the counts, not the shares.
    assert.ok(clozeFirst / cloze > 0.2 && clozeFirst / cloze < 0.5, 'right word first at ' + clozeFirst + ' of ' + cloze);
    assert.ok(callFirst / call > 0.35 && callFirst / call < 0.65, 'right call first at ' + callFirst + ' of ' + call);
});

test('the findings card shows the options in that order and still logs the authored index', () => {
    // async: not precached yet (sw.js), so it must never hold the parser; the
    // card reads it when a clue opens.
    assert.match(SV, /<script src="js\/option-order\.js" async><\/script>/);
    assert.match(SV, /var O = window\.MarsOptionOrder;\s*if \(!O \|\| typeof O\.permutation !== 'function'/, 'the authored order until it has loaded');
    assert.match(SV, /optionOrder\(j\.opts\.length, 'call'\)\.forEach\(function \(i\) \{/);
    assert.match(SV, /optionOrder\(\(note\.options \|\| \[\]\)\.length, 'cloze'\)\.forEach\(function \(i\) \{/);
    assert.match(SV, /O\.permutation\(count, O\.key\(\(sc && sc\.scenarioId\) \|\| sid, locId, active, part\)\)/);
    assert.match(SV, /b\.addEventListener\('click', function \(\) \{ pickCall\(i\); \}\);/, 'the call by authored index');
    assert.match(SV, /b\.addEventListener\('click', function \(\) \{ pickWord\(i\); \}\);/, 'the word by authored index');
    assert.match(SV, /choice: choice,\s+\/\/ option index as authored/, 'finding_attempt keeps the authored index');
});
