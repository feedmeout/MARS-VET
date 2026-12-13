/**
 * The Story Timeline prints no perspective text, and the catalogue's timeframes and key
 * details survive the page's escaping as the same text.
 *
 * renderTimelineAssembly in ar-app/app.js prints the sharer's role and a tick, and interpolates neither the timeframe nor the 80-character
 * keyDetail excerpt: both are the sharer's private piece in the asymmetric arm, and the panel is on every teammate's device
 * (tests/unit/share-shows-role-only.test.mjs). The built-in catalogue (ar-app/scenarios-data.js, loaded in node:vm the way the pages load
 * it) carries no markup in any narrativePerspectives timeframe or keyDetail, but some of those strings hold a bare & or a double quote (the
 * "F&B department" timeframe of tourism-06), and the briefing prints them through the same escaper, which must not change what is shown.
 *
 * Case 1 pins that neither field is interpolated at all, and that the catalogue's strings are text, never markup. Case 2 runs every
 * HTML-significant catalogue string through the page's own _escapeHtml and checks it comes back as entities that decode to the original.
 * Case 2 measures the catalogue and does not depend on the role-only row.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource, withMV, loadMethod, loadMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (p) => readFileSync(resolve(repo, p), 'utf8');
const APP = appSource();

/** A method body, brace-matched from its signature (never byte offsets). */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/** The page's own escaper, lifted from app.js (it calls MV.html.escape, js/shared/mv-core.js). */
const escapeHtml = loadMethod(APP, '_escapeHtml', { MV: loadMV() });

/** The inverse of _escapeHtml, for the round trip. */
const unescapeHtml = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g,
    (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[e]));

/** The canonical catalogue, run the way the pages run it. */
function scenarios() {
    const ctx = { window: {}, console: { log() {}, warn() {}, error() {} } };
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/scenarios-data.js') + '\n;this.__D = SCENARIOS_DATA;', ctx);
    return ctx.__D;
}

/** Every timeframe / keyDetail string in every narrativePerspectives entry, with its language. */
function perspectiveStrings() {
    const out = [];
    const walk = (o) => {
        if (!o || typeof o !== 'object') return;
        if (o.narrativePerspectives && typeof o.narrativePerspectives === 'object') {
            for (const p of Object.values(o.narrativePerspectives)) {
                if (!p || typeof p !== 'object') continue;
                for (const field of ['timeframe', 'keyDetail']) {
                    const v = p[field];
                    if (typeof v === 'string') out.push({ field, lang: null, s: v });
                    else if (v && typeof v === 'object') {
                        for (const [lang, s] of Object.entries(v)) {
                            if (typeof s === 'string') out.push({ field, lang, s });
                        }
                    }
                }
            }
        }
        for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v);
    };
    walk(scenarios());
    return out;
}

const all = perspectiveStrings();
const keyDetails = all.filter((x) => x.field === 'keyDetail').length;
const significant = all.filter((x) => /[&<>"]/.test(x.s));
const fbTimeframes = significant.filter((x) => x.field === 'timeframe' && /^F&B /i.test(x.s));
const quotedDetails = significant.filter((x) => x.field === 'keyDetail' && x.s.includes('"'));
const ampDetails = significant.filter((x) => x.field === 'keyDetail' && !x.s.includes('"') && x.s.includes('&'));

test('case 1: neither perspective field reaches the timeline, and the catalogue gives them text, not markup', () => {
    const src = body(APP, '    renderTimelineAssembly() {');
    assert.ok(keyDetails > 0, 'the catalogue still has key details');
    assert.doesNotMatch(src, /\$\{[^}]*entry\.timeframe/,
        'the timeline must not print the shared timeframe');
    assert.doesNotMatch(src, /\$\{[^}]*entry\.keyDetail/,
        'the timeline must not print any of the shared key detail');
    assert.equal(all.filter((x) => /[<>]/.test(x.s)).length, 0, 'no built-in timeframe/keyDetail carries markup');
    assert.equal(significant.length, fbTimeframes.length + quotedDetails.length + ampDetails.length,
        'every HTML-significant string is an F&B timeframe, a quoted key detail or an & key detail');
});

test('case 2: every HTML-significant built-in string survives the escaping as the same text', () => {
    assert.ok(significant.length > 0, 'the catalogue has strings the escaping rewrites');
    assert.ok(fbTimeframes.some((x) => x.s === 'F&B department' && x.lang === 'en'),
        'the F&B timeframe the escaping is exercised with is a real catalogue string');
    // The Greek says «Τμήμα εστίασης», so the case
    // needs no Greek F&B string.
    for (const { s } of significant) {
        const out = escapeHtml(s);
        assert.ok(!/[<>"]/.test(out) && !/&(?!(amp|lt|gt|quot|#39);)/.test(out),
            `"${s}" still carries a raw HTML-significant character after escaping`);
        assert.equal(unescapeHtml(out), s, `"${s}" does not decode back to itself`);
    }
});
