/**
 * sharing_order is the ordinal position of a share, not the constant 1.
 *
 * The rashomon_sharing schema documents the column as "ordinal position at this location: 1st, 2nd, 3rd, 4th". It is the only
 * record of the ORDER in which a team pooled its evidence, which matters in a study about collaborative information sharing.
 *
 * A per-device counter (`_sharingOrderCounters`) incremented only in markPerspectiveShared() would stop at 1, because every
 * student shares their own role's perspective once per location and applyRemoteShare() (how a teammate's share arrives) never
 * touched it. It would also contradict story_completeness, which IS computed from _sharedPerspectives (updated by
 * applyRemoteShare): the third sharer would file `sharing_order: 1, story_completeness: 0.75`.
 *
 * So the ordinal is the size of the shared set: a new share is already in it, so its size is the new share's ordinal, however
 * many teammates got there first.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const RN = read('ar-app/js/rashomon-narrative.js');

/** A live RashomonNarrative in a stub DOM. */
function makeEngine(teamSize) {
    const listeners = [];
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Object, Array, String, Number, JSON, Math, Date, Map, Set, parseFloat, parseInt,
        module: undefined,
        CustomEvent: function (name, init) { this.type = name; this.detail = init && init.detail; },
        document: { dispatchEvent: (e) => { listeners.push(e); return true; },
                    addEventListener() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(RN, ctx, { filename: 'rashomon-narrative.js' });
    const R = ctx.window.RashomonNarrative;
    assert.ok(R, 'the module must expose itself');

    // Two roles per location is enough for the ordering question; the module
    // reads narrativePerspectives for its text, not for the counting.
    const persp = {};
    for (const r of ['navigator', 'narrator', 'recorder', 'critic']) {
        persp[r] = { timeframe: { en: 'morning', el: 'πρωί' },
                     keyDetail: { en: 'detail ' + r, el: 'λεπτ ' + r } };
    }
    const scenario = { id: 'test-01', locations: [{ content: { narrativePerspectives: persp } }] };
    R.init(scenario, 'navigator', 0, { teamId: 'T1', sessionNumber: 1, teamSize });
    return { R, listeners };
}

test('the first sharer on a device records ordinal 1', () => {
    const { R } = makeEngine(4);
    R.markPerspectiveShared('navigator', 'described_it');
    const h = R._sharingHistory;
    assert.equal(h.length, 1);
    assert.equal(h[0].sharing_order, 1);
    assert.equal(h[0].story_completeness, 0.25, 'one of four');
});

test('sharing AFTER two teammates records ordinal 3, not 1', () => {
    // The whole defect. Two remote shares land first (applyRemoteShare is how a
    // teammate's share reaches the device), then the local student shares.
    const { R } = makeEngine(4);
    R.applyRemoteShare('narrator', 'described_it', Date.now());
    R.applyRemoteShare('recorder', 'described_it', Date.now());
    R.markPerspectiveShared('navigator', 'described_it');
    const row = R._sharingHistory[0];
    assert.equal(row.sharing_order, 3);
    assert.equal(row.story_completeness, 0.75, 'three of four');
});

test('the ordinal and the completeness on one row agree', () => {
    // sharing_order / roles == story_completeness, always. That identity is
    // what the old counter broke.
    for (const before of [0, 1, 2, 3]) {
        const { R } = makeEngine(4);
        const others = ['narrator', 'recorder', 'critic'].slice(0, before);
        for (const r of others) R.applyRemoteShare(r, 'described_it', Date.now());
        R.markPerspectiveShared('navigator', 'described_it');
        const row = R._sharingHistory[0];
        assert.equal(row.sharing_order, before + 1, `after ${before} remote shares`);
        assert.equal(row.story_completeness, parseFloat(((before + 1) / 4).toFixed(2)));
    }
});

// Updated when four roles came to every team: the two cases below pinned the
// rule that ran a team of three without a Critic (completeness out of three,
// "all three roles"). A team of three now seats one student on
// Navigator+Narrator and holds all four roles, so it counts out of four.

test('a three-member team counts out of four, like every team', () => {
    const { R } = makeEngine(3);
    R.applyRemoteShare('narrator', 'described_it', Date.now());
    R.markPerspectiveShared('navigator', 'described_it');
    const row = R._sharingHistory[0];
    assert.equal(row.sharing_order, 2);
    assert.equal(row.story_completeness, 0.5,
        'four roles operate in a team of three — the pair holds two of them');
});

test('the device-local counter is gone, not merely unused', () => {
    const codeOnly = RN
        .replace(/^[ \t]*\/\/.*$/gm, '')
        .replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/_sharingOrderCounters/.test(codeOnly),
        'a counter left in place is a counter someone re-wires');
    assert.match(codeOnly, /const sharingOrder = completeness\.sharedRoles\.length;/);
});

test('the ordinal is computed AFTER this share is counted', () => {
    // If completeness were taken before the local share was recorded, every
    // ordinal would be one too low and the first sharer would file 0.
    const { R } = makeEngine(4);
    R.markPerspectiveShared('navigator', 'described_it');
    assert.ok(R._sharingHistory[0].sharing_order >= 1, 'never zero');
});

// ── the writing prompt, for a team that has three roles ──────────────────

test('a three-member team is told to cover the four roles it holds', () => {
    const { R } = makeEngine(3);
    R.applyRemoteShare('narrator', 'described_it', Date.now());
    for (const lang of ['en', 'el']) {
        const prompt = R.getWritingPrompt(lang);
        assert.ok(prompt && prompt.length, `${lang} prompt must exist`);
    }
    assert.match(R.getWritingPrompt('en'), /all four roles/);
    assert.match(R.getWritingPrompt('el'), /τέσσερις ρόλους/);
});

test('a four-member team still reads "four"', () => {
    const { R } = makeEngine(4);
    R.applyRemoteShare('narrator', 'described_it', Date.now());
    assert.match(R.getWritingPrompt('en'), /all four roles/);
    assert.match(R.getWritingPrompt('el'), /τέσσερις ρόλους/);
});

test('the Greek numeral is the accusative the sentence needs', () => {
    // «να καλύπτει και τους ΤΡΕΙΣ ρόλους» — not «τρία», which would be the
    // neuter and is what a bare digit-to-word map usually produces.
    const codeOnly = RN.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.match(codeOnly, /3: 'τρεις'/);
    assert.match(codeOnly, /4: 'τέσσερις'/);
});

// ── the language nobody ever set ─────────────────────────────────────────
//
// setLanguage() existed on RashomonNarrative and was called from NOWHERE in the
// app, so _language sat on its 'en' default for the whole study. The module
// resolves perspective text to a plain STRING before putting it on the
// perspective-shared event, and dialogue-system's getText passes a string
// straight through — so its own language never got a say. A Greek student in
// the asymmetric arm read the NPC acknowledgement as «Καλά, τώρα η ομάδα
// ξέρει για the morning routine check από τον Πλοηγό».

test('the emitted perspective text follows the language that was set', () => {
    const { R, listeners } = makeEngine(4);
    R.setLanguage('el');
    R.markPerspectiveShared('navigator', 'described_it');
    const ev = listeners.filter((e) => e.type === 'perspective-shared').pop();
    assert.ok(ev, 'a perspective-shared event must be dispatched');
    assert.equal(ev.detail.timeframe, 'πρωί', 'Greek, not the en default');
    assert.equal(ev.detail.keyDetail, 'λεπτ navigator');
});

// Rewritten when a teammate's share stopped carrying perspective text. The
// case pinned that the remote event's timeframe was Greek; the remote event
// now carries no timeframe in any language, because that text is the
// teammate's private piece and the event reaches every listener on the
// device (tests/unit/share-shows-role-only.test.mjs).
test('a teammate\'s remote share carries no perspective text, in either language', () => {
    for (const lang of ['el', 'en']) {
        const { R, listeners } = makeEngine(4);
        R.setLanguage(lang);
        R.applyRemoteShare('narrator', 'described_it', Date.now());
        const ev = listeners.filter((e) => e.type === 'perspective-shared').pop();
        assert.equal(ev.detail.role, 'narrator');
        assert.equal(ev.detail.timeframe, '');
        assert.equal(ev.detail.keyDetail, '');
    }
});

test('every surface that starts Rashomon sets its language first', () => {
    // Init AND the toggle, on BOTH pages. A student whose app is already Greek
    // never toggles, and a student who toggles mid-scene must not be left in
    // the language the page opened in.
    const APP = read('ar-app/app.js');
    const VIEWER = read('ar-app/scene-viewer.html');
    for (const [src, name] of [[APP, 'app.js'], [VIEWER, 'scene-viewer.html']]) {
        const calls = (src.match(/RashomonNarrative\.setLanguage\(/g) || []).length;
        assert.ok(calls >= 2, `${name}: expected init AND toggle, found ${calls}`);
    }
    // And the language must be set before init() on each page.
    //
    // Anchored on "no init happens in between", not a byte distance: the
    // options argument and its comment sit between the calls at both sites,
    // and a fixed window would report a missing call and not a moved one. The distance was
    // never the guarantee — the ORDER is.
    for (const [src, name, initNeedle] of [
        [APP, 'app.js', 'window.RashomonNarrative.init(scenario'],
        [VIEWER, 'scene-viewer.html', 'window.RashomonNarrative.init(currentScenario'],
    ]) {
        const at = src.indexOf(initNeedle);
        assert.ok(at > 0, `${name}: the init call must exist`);
        const lang = src.lastIndexOf('RashomonNarrative.setLanguage(', at);
        assert.ok(lang > 0, `${name}: the language must be set before init`);
        assert.ok(!/RashomonNarrative\.init\(/.test(src.slice(lang, at)),
            `${name}: nothing may re-init between setting the language and init`);
    }
});
