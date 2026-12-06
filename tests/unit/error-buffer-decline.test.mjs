/**
 * A student who declined kept their crash
 * reports on the device for ever.
 *
 * The fix corrected the half that mattered most: the offline queue used to upload
 * itself a few seconds after load, whatever the student went on to choose, so
 * payloads buffered before the consent screen were sent even by someone who
 * then declined. That path is gated now.
 *
 * What the fix deliberately did NOT do is drop the buffer, and it said why: with
 * no decision yet `hasConsented()` is false but the student may still consent,
 * and the documented design is that those reports flush once they do.
 *
 * **A decline is not undecided.** That distinction is the row. A learner who
 * said no should not still have crash reports about their session sitting in
 * their browser — device-local is not nowhere.
 *
 * THE THREE STATES THE TESTS EXIST TO KEEP APART:
 *
 *   undecided   buffer SURVIVES  — the whole point of the buffer's design
 *   declined    buffer DROPPED   — the row fixed here
 *   DNT on      buffer SURVIVES  — a recorded decision chose that explicitly: DNT can be
 *                                  turned off again, and discarding a
 *                                  student's reports is not what the signal
 *                                  asked for
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readFileSync(resolve(repo, 'ar-app/js/error-reporting.js'), 'utf8');

const QUEUE_KEY = 'marsvet_error_queue';
const CONSENT_KEY = 'marsvet_research_consent';

/**
 * Load the real module with a Map-backed localStorage and no Firebase, so the
 * flush reaches its gates and stops there.
 */
function load({ consent, guest = false, dnt = false, queue = [{ message: 'boom' }] } = {}) {
    const store = new Map();
    if (queue !== null) store.set(QUEUE_KEY, JSON.stringify(queue));
    if (consent !== undefined) store.set(CONSENT_KEY, typeof consent === 'string'
        ? consent : JSON.stringify(consent));
    if (guest) store.set('marsvet_guest_mode', 'true');

    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        sessionStorage: { getItem: () => null, setItem() {} },
        JSON, Date, Object, Array, String, Number, Math, Promise, Set, Map,
        setTimeout: () => 0, clearTimeout: () => {},
        navigator: { userAgent: 'test' },
        location: { href: 'https://ar-vet.web.app/' },
        addEventListener() {},
    };
    ctx.window = ctx;
    if (dnt) ctx.MARSVET_doNotTrack = () => true;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    return {
        api: ctx.MarsvetErrorReporting,
        queued: () => {
            const raw = store.get(QUEUE_KEY);
            return raw === undefined ? null : JSON.parse(raw);
        },
    };
}

const flush = (d) => d.api.flush();   // the module exports it as `flush`

// ---------------------------------------------------------------------------
// The three states, kept apart.
// ---------------------------------------------------------------------------

test('a DECLINE drops the buffer', () => {
    const d = load({ consent: { declined: true, dataCollection: false } });
    flush(d);
    assert.equal(d.queued(), null, 'a learner who said no must not keep crash reports on the device');
});

test('UNDECIDED keeps the buffer — the buffer\'s design, unchanged', () => {
    // No consent record at all. The student may still consent, and the
    // documented behaviour is that the buffered reports flush when they do.
    const d = load({ consent: undefined });
    flush(d);
    assert.equal(d.queued().length, 1, 'an undecided buffer must survive to be flushed later');
});

test('DO NOT TRACK keeps the buffer — a recorded decision chose that explicitly', () => {
    // DNT can be turned off again, and discarding a student's buffered reports
    // is a decision the signal did not ask for. Conflating it with a decline
    // would quietly overrule that.
    const d = load({ consent: undefined, dnt: true });
    flush(d);
    assert.equal(d.queued().length, 1);
});

test('a CONSENTING student with DNT on keeps the buffer', () => {
    // The case the other DNT test cannot reach: with no consent record the
    // predicate returns early, so a mutant that folded DNT into the decline
    // check survived it. Here the record EXISTS and says yes, and DNT is on —
    // The recorded decision is that the buffer is left in place, because DNT can
    // be turned off again. Folding DNT into "declined" would silently overrule
    // that and destroy a consenting student's reports.
    const d = load({ consent: { dataCollection: true }, dnt: true });
    flush(d);
    assert.equal(d.queued().length, 1);
});

test('GUEST MODE keeps the buffer — it is a device state, not a decision', () => {
    // A guest who later signs in and consents should still get their reports
    // flushed, so guest mode is deliberately outside the decline predicate.
    const d = load({ consent: undefined, guest: true });
    flush(d);
    assert.equal(d.queued().length, 1);
});

// ---------------------------------------------------------------------------
// Every shape a decline is written in.
// ---------------------------------------------------------------------------

test('every recorded form of "no" drops the buffer', () => {
    for (const consent of [
        { declined: true },
        { dataCollection: false },
        { revoked: true },                          // isGuestMode() misses the revoked shape
        { declined: true, dataCollection: false },
        { dataCollection: true, revoked: true },     // flag flipped, consent withdrawn
    ]) {
        const d = load({ consent });
        flush(d);
        assert.equal(d.queued(), null, `not dropped for ${JSON.stringify(consent)}`);
    }
});

test('a CONSENT record is not mistaken for a decline', () => {
    // The failure that would silently destroy the reports the error reporter exists
    // to collect.
    const d = load({ consent: { dataCollection: true } });
    flush(d);
    assert.equal(d.queued().length, 1, 'a consenting student must keep their queued reports');
});

test('an unreadable consent record is treated as UNDECIDED, not declined', () => {
    // Corrupt storage is not evidence of a decision, and dropping on it would
    // discard the buffers of undecided students too.
    for (const consent of ['{not json', '', 'null']) {
        const d = load({ consent });
        flush(d);
        assert.ok(d.queued() && d.queued().length === 1,
            `a ${JSON.stringify(consent)} record must not read as a decline`);
    }
});

// ---------------------------------------------------------------------------
// It cannot buffer for someone who declined, either.
// ---------------------------------------------------------------------------

test('the guard sits at the buffer WRITER, not only at its caller', () => {
    // send() already refuses on isGuestMode(), so the declined write is not
    // reachable today. The guard belongs where the write happens: the next
    // caller added will not know it has to check first.
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const at = code.indexOf('function bufferOffline');
    assert.notEqual(at, -1, 'the buffer writer must still exist');
    const body = code.slice(at, code.indexOf('\n    }', at));
    assert.match(body, /hasDeclinedDataCollection\(\)/,
        'bufferOffline must refuse to write for a student who declined');
});

test('nothing is transmitted by the drop — it is a localStorage removal', () => {
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const at = code.indexOf('function dropBufferedReports');
    assert.notEqual(at, -1);
    const body = code.slice(at, code.indexOf('\n    }', at));
    assert.match(body, /localStorage\.removeItem\(QUEUE_KEY\)/);
    assert.ok(!/firestore|collection\(|fetch\(/.test(body),
        'dropping a declined student\'s buffer must not report that it happened');
});
