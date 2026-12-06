/**
 * HUB-2: a teacher's second signed-in browser kept its stale class list and
 * research-arm pins, and wrote them over newer changes.
 *
 * Reproduced in two Chromium profiles of one PX slot against the emulators:
 * browser B moved Alpha to week 4 and created Beta; browser A reloaded and
 * still showed "Alpha — Week 1" and no Beta, then changed only Deliberation,
 * and teacherClasses/{uid} became "Demo w4 | Alpha w1 d20" — Beta gone, the
 * week regressed, and a student device of Alpha went back to week 1. Pins:
 * A pinned Alpha AR + Asymmetric, B moved it to AR + Symmetric, A reloaded,
 * opened the Teams tab, and T001 went back to AR_ASYMMETRIC in Firestore
 * while teacherConditions still said AR_SYMMETRIC.
 *
 * 1. The class list is adopted from teacherClasses/{uid} whenever the cloud
 *    holds one, not only when the browser has none.
 * 2. A pin the browser already holds is replaced by the cloud entry when
 *    that entry is newer (assignedAt); a local newer pin still wins, and a
 *    class the cloud has no pin for keeps the local one.
 *
 *    Since the live pin sync (hub-arm-cleared-elsewhere) the cloud entry
 *    replaces the local pin whatever the two assignedAt say: every pin
 *    change is written through for its class at once, and a later stamp from
 *    another browser's clock is no proof the pin is newer. The fourth case
 *    below says so now.
 *
 * Fails against the unmodified tree: 2 of 5.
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
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');

function slice(from, to, after = 0) {
    const a = HUB.indexOf(from, after);
    assert.notEqual(a, -1, 'missing: ' + from);
    const b = HUB.indexOf(to, a);
    assert.notEqual(b, -1, 'missing: ' + to);
    return { src: HUB.slice(a, b), end: b };
}

// ── 1. the class list ───────────────────────────────────────────────────────

/** The hydration from `const localEmpty` up to the pins block, as real code. */
async function hydrate({ local, cloud }) {
    const { src } = slice('const localEmpty = localClasses.length === 0;', '// Hydrate the class→arm pins too.');
    const store = new Map();
    if (local) store.set('marsvet-classes', JSON.stringify(local));
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const db = { collection: (name) => ({ doc: () => ({ get: async () => (name === 'teacherClasses'
        ? { exists: cloud !== null, data: () => ({ classes: cloud }) }
        : { exists: false }) }) }) };
    let renders = 0, headers = 0;
    // eslint-disable-next-line no-new-func
    const run = new Function('localClasses', 'localStorage', 'db', 'user', 'console',
        'mcRenderClassList', 'mcRenderSettingsSubtab', 'mcRenderDetailHeader', 'gateWriteWithTimeout',
        `return (async () => { ${src} })();`);
    await run(local || [], localStorage, db, { uid: 't1' }, { log() {}, warn() {} },
        () => { renders++; }, () => {}, () => { headers++; }, async (p) => p);
    return { stored: JSON.parse(store.get('marsvet-classes') || 'null'), renders, headers };
}

const DEMO = { name: 'Demo class (Tourism)', week: 4, specId: 'C90' };

test('a browser that already holds a list still adopts the cloud copy', async () => {
    const stale = [DEMO, { name: 'Alpha', week: 1, specId: 'C01' }];
    const cloud = [DEMO, { name: 'Alpha', week: 4, specId: 'C01' }, { name: 'Beta', week: 1, specId: 'C02' }];
    const r = await hydrate({ local: stale, cloud });
    assert.deepEqual(r.stored, cloud,
        'the second browser kept its stale list — its next save would write it over the cloud');
    assert.equal(r.renders, 1, 'the sidebar is redrawn from the adopted list');
    assert.equal(r.headers, 1, 'the class header is redrawn too — it was drawn from the stale list');
});

test('an empty browser still hydrates, and an empty cloud list is never adopted', async () => {
    assert.deepEqual((await hydrate({ local: null, cloud: [DEMO] })).stored, [DEMO]);
    const local = [DEMO, { name: 'Alpha', week: 1, specId: 'C01' }];
    assert.deepEqual((await hydrate({ local, cloud: [] })).stored, local,
        'a cloud doc with no classes must not wipe the local list');
});

// ── 2. the pins ─────────────────────────────────────────────────────────────

/**
 * The sign-in hydration's rule for cloud pins against the device's own map
 * (applyPinRecord, which the live listener follows too). No clear records
 * here; hub-arm-cleared-elsewhere covers those.
 */
function mergePins(pins, hydrated) {
    const { src } = slice('const applyPinRecord = (pins, doc, watched) => {', '\n                    };');
    // eslint-disable-next-line no-new-func
    const apply = new Function(src + '\n                    };\nreturn applyPinRecord;')();
    const { changed } = apply(pins, { assignments: hydrated }, null);
    return { pins, added: changed.length };
}

const pin = (condition, assignedAt) => ({ condition, assignedAt, assignedBy: 'px01@example.org' });

test('a pin changed on another device replaces the stale local one', () => {
    const r = mergePins({ Alpha: pin('AR_ASYMMETRIC', '2026-10-23T10:00:00.000Z') },
        { Alpha: pin('AR_SYMMETRIC', '2026-10-23T11:00:00.000Z') });
    assert.equal(r.pins.Alpha.condition, 'AR_SYMMETRIC',
        'the stale pin stayed — the next Teams paint restamps the teams into the old arm');
    assert.equal(r.added, 1, 'the merged map must be stored');
});

test('the cloud copy wins over a local pin whatever the two assignedAt say', () => {
    // Stamped by the browsers' own clocks, which need not agree.
    const r = mergePins({ Alpha: pin('AR_SYMMETRIC', '2026-10-23T11:00:00.000Z') },
        { Alpha: pin('AR_ASYMMETRIC', '2026-10-23T10:00:00.000Z') });
    assert.equal(r.pins.Alpha.condition, 'AR_ASYMMETRIC',
        'the local pin stayed for its later stamp — the next Teams paint restamps against the cloud');
    assert.equal(r.added, 1);
});

test('a class the cloud has no pin for keeps its local pin, and a cloud-only pin is added', () => {
    const local = { Alpha: pin('PAPER_SYMMETRIC', '2026-10-23T10:00:00.000Z') };
    const r = mergePins(Object.assign({}, local), { Beta: pin('AR_SYMMETRIC', '2026-10-23T12:00:00.000Z') });
    assert.equal(r.pins.Alpha.condition, 'PAPER_SYMMETRIC');
    assert.equal(r.pins.Beta.condition, 'AR_SYMMETRIC');
    assert.equal(r.added, 1);
});
