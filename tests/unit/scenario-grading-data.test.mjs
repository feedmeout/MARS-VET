/**
 * Grading ground-truth data invariants.
 *
 * 1. Every location of every scenario must yield non-empty role
 *    requirements from App.extractRequiredInfoElements — a location with
 *    zero requirements silently falls into the length-only scoring
 *    fallback (the "Good Teamwork! 50%" bug the study lead reproduced on
 *    the hvac-refrigeration-01 condenser location).
 * 2. Every high-scaffold template's authored `scaffolding.high.answers`
 *    array must align 1:1 with the template's blanks (runs of 3+ "_"),
 *    and every entry must have a valid shape (accept / num / range / null).
 *
 * Loads the CANONICAL ar-app/scenarios-data.js and ar-app/app.js under a
 * fake window (no browser). Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const AR_APP = resolve(here, '..', '..', 'ar-app');

function makeContext() {
    const storage = { getItem() { return null; }, setItem() {}, removeItem() {} };
    const document = {
        // A script tag runs MID-PARSE, so 'loading' is the honest value for
        // a stub standing in for the document while app.js is evaluated.
        // app.js now boots on readystatechange rather than DOMContentLoaded
        // (a hung deferred script means the latter never fires), and without
        // 'loading' the stub read as already-parsed and constructed the whole app
        // against a DOM that has none of its elements. The suite is about the
        // grading data, not the boot.
        readyState: 'loading',
        addEventListener() {}, getElementById() { return null; },
        querySelector() { return null; }, querySelectorAll() { return []; },
        body: {}, documentElement: {},
    };
    const window = {
        document, addEventListener() {}, dispatchEvent() {},
        localStorage: storage, location: { search: '' }, navigator: { userAgent: 'node' },
    };
    window.window = window;
    return vm.createContext({
        console: { log() {}, warn() {}, error() {} },
        window, document, localStorage: storage, sessionStorage: storage,
        navigator: window.navigator, location: window.location,
        setTimeout, clearTimeout, setInterval, clearInterval,
        alert() {}, URLSearchParams, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    });
}

const ctx = makeContext();
vm.runInContext(readFileSync(resolve(AR_APP, 'scenarios-data.js'), 'utf8'), ctx, { filename: 'scenarios-data.js' });
vm.runInContext(appSource(), ctx, { filename: 'app.js' });

// Bare-identifier SCENARIOS_DATA lives in the context's global lexical scope.
const DATA = vm.runInContext('SCENARIOS_DATA', ctx);
const app = vm.runInContext('Object.create(MARSVETApp.prototype)', ctx);

const allLocations = [];
for (const courseKey of Object.keys(DATA)) {
    for (const sc of DATA[courseKey].scenarios || []) {
        (sc.locations || []).forEach((loc, li) => {
            allLocations.push({ courseKey, sid: sc.id, li, loc });
        });
    }
}

test('scenario data walk sees both courses and all locations', () => {
    assert.ok(Object.keys(DATA).includes('hvac-refrigeration'));
    assert.ok(Object.keys(DATA).includes('tourism'));
    assert.ok(allLocations.length >= 20, `expected >= 20 locations, saw ${allLocations.length}`);
});

test('every location yields non-empty role requirements (no length-only fallback)', () => {
    const empty = [];
    for (const { sid, li, loc } of allLocations) {
        const req = app.extractRequiredInfoElements(loc);
        const roles = Object.keys(req);
        if (roles.length === 0) empty.push(`${sid} loc[${li}]`);
        for (const role of roles) {
            assert.ok(Array.isArray(req[role]) && req[role].length > 0,
                `${sid} loc[${li}] role ${role} has empty requirement items`);
            for (const item of req[role]) {
                assert.ok(Array.isArray(item.terms) && item.terms.length > 0,
                    `${sid} loc[${li}] role ${role} requirement has no terms`);
            }
        }
    }
    assert.deepEqual(empty, [], `locations with ZERO requirements: ${empty.join(', ')}`);
});

test('the condenser location (hvac-refrigeration-01 loc[1]) is graded — regression', () => {
    const entry = allLocations.find(({ sid, li }) => sid === 'hvac-refrigeration-01' && li === 1);
    assert.ok(entry, 'condenser location exists');
    const req = app.extractRequiredInfoElements(entry.loc);
    assert.ok(Object.keys(req).length >= 1, 'condenser location must register requirements');
});

const BLANK_RE = /_{3,}/g;
const isLangList = (o) => o && typeof o === 'object' &&
    Array.isArray(o.en) && Array.isArray(o.el) &&
    (o.en.length + o.el.length) > 0;
const isHint = (o) => o && typeof o === 'object' &&
    typeof o.en === 'string' && o.en.length > 0 &&
    typeof o.el === 'string' && o.el.length > 0;

test('every high-scaffold template has an answers array aligned with its blanks', () => {
    let templates = 0;
    let blanks = 0;
    let keyed = 0;
    for (const { courseKey, sid, li, loc } of allLocations) {
        const high = loc.writingTask?.scaffolding?.high;
        if (!high || !high.template) continue;
        // The tripwire counts the twelve scenarios and training; a library
        // extension scenario (`extension: true`) is checked but not counted.
        const extension = (DATA[courseKey].scenarios || []).some((s) => s.id === sid && s.extension === true);
        if (!extension) templates++;
        const blankCount = (high.template.match(BLANK_RE) || []).length;
        blanks += blankCount;
        assert.ok(Array.isArray(high.answers),
            `${sid} loc[${li}]: high template is missing its answers array`);
        assert.equal(high.answers.length, blankCount,
            `${sid} loc[${li}]: ${blankCount} blanks but ${high.answers.length} answer entries`);

        high.answers.forEach((entry, i) => {
            if (entry === null) return; // genuinely open blank
            assert.ok(entry && typeof entry === 'object',
                `${sid} loc[${li}] answers[${i}] must be null or an object`);
            const kinds = ['accept', 'num', 'range'].filter((k) => entry[k] !== undefined);
            assert.equal(kinds.length, 1,
                `${sid} loc[${li}] answers[${i}] must have exactly one of accept|num|range`);
            assert.ok(isHint(entry.hint),
                `${sid} loc[${li}] answers[${i}] needs a bilingual hint (en+el)`);
            if (entry.accept) {
                assert.ok(isLangList(entry.accept),
                    `${sid} loc[${li}] answers[${i}].accept needs en[] and el[]`);
                // The everyday wordings that only the check takes, each once.
                const { en, el, also = ['-'], ...rest } = entry.accept;
                assert.deepEqual(Object.keys(rest), [], `${sid} loc[${li}] answers[${i}].accept holds en, el and also`);
                assert.ok(Array.isArray(also) && also.length > 0 && also.every(v => typeof v === 'string' && v.trim() === v && v),
                    `${sid} loc[${li}] answers[${i}].accept.also must be a list of words`);
                assert.equal(new Set([...en, ...also]).size, new Set(en).size + also.length,
                    `${sid} loc[${li}] answers[${i}].accept.also repeats a wording`);
            }
            if (entry.num) {
                assert.equal(typeof entry.num.value, 'number',
                    `${sid} loc[${li}] answers[${i}].num.value must be a number`);
                assert.ok(entry.num.tol === undefined || typeof entry.num.tol === 'number');
            }
            if (entry.range) {
                assert.equal(typeof entry.range.min, 'number');
                assert.equal(typeof entry.range.max, 'number');
                assert.ok(entry.range.min < entry.range.max,
                    `${sid} loc[${li}] answers[${i}].range must have min < max`);
            }
            keyed++;
        });
    }
    // 24 = (6 study weeks + the Week 0 training scenario) × 2 locations,
    // duplicated across the 2 sector buckets the training scenario lives in:
    // hvac 7×2 + tourism 7×2 − but only high-scaffold templates count, and
    // every location of every scenario ships one. Bump the tripwire when a
    // scenario is added or removed on purpose.
    assert.equal(templates, 24, `expected 24 high templates, saw ${templates}`);
    assert.ok(blanks >= 300, `expected 300+ blanks across templates, saw ${blanks}`);
    assert.ok(keyed >= 200, `expected 200+ answered blanks, saw ${keyed}`);
});

test('split sector files carry the same answers arrays as the canonical file', () => {
    const splitCtx = makeContext();
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
        vm.runInContext(readFileSync(resolve(AR_APP, f), 'utf8'), splitCtx, { filename: f });
    }
    const SPLIT = vm.runInContext('window.SCENARIOS_DATA', splitCtx);
    for (const { courseKey, sid, li, loc } of allLocations) {
        const high = loc.writingTask?.scaffolding?.high;
        if (!high || !high.template) continue;
        const splitLoc = SPLIT[courseKey].scenarios.find((s) => s.id === sid).locations[li];
        // JSON comparison — the two objects come from different vm realms,
        // so prototype-sensitive deepStrictEqual would always fail.
        assert.equal(JSON.stringify(splitLoc.writingTask.scaffolding.high.answers),
            JSON.stringify(high.answers),
            `${sid} loc[${li}]: split file answers drifted from canonical`);
    }
});
