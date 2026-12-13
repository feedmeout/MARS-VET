/**
 * Paper SYMMETRIC slips do not say "NAVIGATOR ONLY:".
 *
 * The authored roleExclusiveInfo strings open with a role-scoping heading ("NAVIGATOR ONLY:", "ΜΟΝΟ ΠΛΟΗΓΟΣ:").
 * Every piece is one block (224 headings, all at the head); a teacher's own scenario may still join blocks, so the
 * rule below also strips an interior heading and is tested on such a string.
 *
 * In the SYMMETRIC arm every card carries the UNION of all four roles' evidence; that union IS the manipulation.
 * The AR symmetric panel strips every heading, so the printed kit must too: a head-only stripOnly() would have a
 * paper symmetric team read "NAVIGATOR ONLY:" on a card the whole team is meant to share, while an AR symmetric
 * team read none. That would be a difference between two cells of a 2x2 produced by a missing regex flag, on the
 * axis the study is measuring.
 *
 * There is one copy of the pattern, in js/role-marker.js, for the same reason as js/answer-match.js and
 * js/decision-text.js. The station page takes both rules from js/brief-model.js, which delegates to role-marker.js
 * (forRole: the leading rule by default, every marker on request). The delegation case pins that and runs it over
 * the whole catalogue: through the station page, the card of every role at every station loses exactly its opening
 * heading and the shared brief loses every heading, and no inline copy of the pattern is in app.js, the model or the
 * renderer. (The corpus count of the first case is for the content rewrite to update when the texts change.)
 *
 * Mutation: the model stripping its own way (a local regex instead of the module) fails that case.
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
const HUB = read('ar-app/hub.html');
const APP = read('ar-app/app.js');
const SW = read('ar-app/sw.js');

function loadWorld() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Object, Array, String, Number, JSON, Math, Date, RegExp, module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js',
                     'ar-app/scenarios-tourism.js', 'ar-app/js/role-marker.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    return { DATA: ctx.window.SCENARIOS_DATA, RM: ctx.window.MARSVET_RoleMarker };
}
const { DATA, RM } = loadWorld();

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
/** Any role-scoping heading at a line start — deliberately looser than the
 *  module's own pattern, so a heading the module misses is still detected. */
const DETECT = /(?:^|\n)[ \t]*[\p{Lu}\d '‘’"().\t-]{0,38}?(?:ONLY|ΜΟΝΟ)[\p{Lu}\d '‘’"().\t-]{0,25}?:/gu;

function authoredStrings() {
    const out = [];
    for (const entry of Object.values(DATA)) {
        const list = Array.isArray(entry) ? entry : (entry && entry.scenarios) || [];
        for (const s of list) {
            // The corpus figures are the twelve scenarios' and training's: the
            // library's extension scenarios (`extension: true`) are left out
            // explicitly; extension-scenarios.test.mjs strips their headings.
            if (s.extension === true) continue;
            (s.locations || []).forEach((loc, i) => {
                const rei = (loc.content || {}).roleExclusiveInfo || {};
                for (const r of ROLES) {
                    for (const lang of ['en', 'el']) {
                        const raw = (rei[r] && (typeof rei[r] === 'string' ? rei[r] : rei[r][lang])) || '';
                        if (raw) out.push({ id: `${s.id}[${i}] ${r} ${lang}`, raw });
                    }
                }
            });
        }
    }
    return out;
}
const STRINGS = authoredStrings();
const countMarkers = (s) => (String(s).match(DETECT) || []).length;

test('every authored piece opens with a heading, and since the cut none carries an interior one', () => {
    // A piece is one block, so the catalogue carries no interior heading. The
    // distinction stays for a teacher's own scenario, which may still join
    // blocks; the next case keeps the rule tested on such a string.
    assert.ok(STRINGS.length >= 200, `expected the full corpus, got ${STRINGS.length}`);
    const total = STRINGS.reduce((n, s) => n + countMarkers(s.raw), 0);
    const leading = STRINGS.filter((s) => countMarkers(s.raw) > 0).length;
    assert.equal(leading, 224, 'every authored string opens with one');
    assert.equal(total - leading, 0, 'and none carries a second, interior one');
});

test('stripAll leaves no heading anywhere in the catalogue', () => {
    const left = STRINGS.filter((s) => countMarkers(RM.stripAll(s.raw)) > 0);
    assert.deepEqual(left.map((s) => s.id), [],
        'a symmetric card must not tell one role the evidence is not theirs');
});

test('stripLeading takes the first and leaves the rest — the asymmetric rule', () => {
    // The catalogue has no interior heading since the 9 Dec cut, so the case
    // is a joined block as a teacher's own scenario may write one.
    const joined = [
        { id: 'joined en', raw: 'NAVIGATOR ONLY: My record shows the door open.\nCRITIC ONLY: It does not show who left it.' },
        { id: 'joined el', raw: 'ΜΟΝΟ ΠΛΟΗΓΟΣ: Το αρχείο μου δείχνει την πόρτα ανοιχτή.\nΜΟΝΟ ΚΡΙΤΙΚΟΣ: Δεν δείχνει ποιος την άφησε.' },
    ];
    const withInterior = STRINGS.concat(joined).filter((s) => countMarkers(s.raw) > 1);
    assert.ok(withInterior.length >= 2, 'the case has to exist for the rule to matter');
    for (const s of withInterior) {
        assert.equal(countMarkers(RM.stripLeading(s.raw)), countMarkers(s.raw) - 1,
            `${s.id}: exactly one heading removed`);
    }
    for (const s of STRINGS) {
        assert.ok(countMarkers(RM.stripLeading(s.raw)) < countMarkers(s.raw) || countMarkers(s.raw) === 0,
            `${s.id}: the opening heading must go`);
    }
});

test('nothing but the headings is removed', () => {
    // The real risk of a broader pattern: eating scenario content. Removing
    // the headings by name and by the module must agree word for word.
    const byName = (t) => String(t).replace(
        /((NAVIGATOR|NARRATOR|RECORDER|CRITIC)\s+ONLY|ΜΟΝΟ\s+(ΠΛΟΗΓΟΣ|ΑΦΗΓΗΤΗΣ|ΚΑΤΑΓΡΑΦΕΑΣ|ΚΡΙΤΙΚΟΣ)):/gu, '');
    const norm = (t) => String(t).replace(/\s+/g, ' ').trim();
    const damaged = STRINGS.filter((s) => norm(RM.stripAll(s.raw)) !== norm(byName(s.raw)));
    assert.deepEqual(damaged.map((s) => s.id), []);
});

test('ordinary prose containing "only" survives', () => {
    // "The machine asked for FOUR signatures. Only one had been collected."
    // is scenario content, and a looser pattern would have eaten it.
    const prose = 'The machine asked for FOUR signatures. Only one had been collected. '
        + 'WARNING: pressure test not done. Είχε συλλεχθεί μόνο μία.';
    assert.equal(RM.stripAll(prose), prose);
    assert.equal(RM.stripLeading(prose), prose);
    // A heading is still a heading when an emoji precedes it.
    assert.equal(RM.stripAll('🎤 NARRATOR ONLY: the guard heard it.'), 'the guard heard it.');
});

test('both languages, all four roles', () => {
    for (const [en, el] of [['NAVIGATOR', 'ΠΛΟΗΓΟΣ'], ['NARRATOR', 'ΑΦΗΓΗΤΗΣ'],
                            ['RECORDER', 'ΚΑΤΑΓΡΑΦΕΑΣ'], ['CRITIC', 'ΚΡΙΤΙΚΟΣ']]) {
        assert.equal(RM.stripAll(`${en} ONLY: body`), 'body');
        assert.equal(RM.stripAll(`ΜΟΝΟ ${el}: σώμα`), 'σώμα');
    }
});

test('a missing string is answered, not thrown at', () => {
    // A location with no roleExclusiveInfo for one role is normal authoring;
    // it must not take down the whole print run.
    for (const v of [null, undefined, '']) {
        assert.equal(RM.stripAll(v), '');
        assert.equal(RM.stripLeading(v), '');
    }
});

// ── the wiring ───────────────────────────────────────────────────────────

test('the printed kit uses the SYMMETRIC rule for the shared union', () => {
    // The kit takes both rules from the brief model, as the station page does, and
    // the model delegates to this module (forRole: the leading rule by
    // default, every marker with { marker: 'all' }). The printed strings are
    // compared with the AR card and team brief in
    // paper-slip-brief-parity.test.mjs; the kit golden checks the markers
    // slip by slip in the real print.
    const gen = HUB.slice(HUB.indexOf('async function generateCaseMats('));
    assert.match(gen, /teamOrder\.map\(r => BM\.forRole\(location, r, cardLang, \{ marker: 'all' \}\)\)/,
        'the union printed on every card must carry no role headings');
    assert.match(gen, /const m = BM\.forRole\(location, role, cardLang\);/,
        'and the asymmetric slip keeps its interior separators (the leading rule)');
    assert.match(read('ar-app/js/brief-model.js'), /return mode === 'all' \? rm\.stripAll\(s\) : rm\.stripLeading\(s\);/,
        'the model goes through the module for both');
    assert.ok(!/const stripOnly = \(s\) =>/.test(HUB),
        'the hub-local copy must be gone, not merely bypassed');
});

test('the app delegates both of its copies', () => {
    // The asymmetric card and the shared brief are drawn from the brief model,
    // which goes through the module for both rules.
    const MODEL = read('ar-app/js/brief-model.js');
    assert.match(MODEL, /return mode === 'all' \? rm\.stripAll\(s\) : rm\.stripLeading\(s\);/,
        'the asymmetric and symmetric pages both go through the module');
    for (const [name, src] of [['app.js', APP], ['brief-model.js', MODEL], ['briefing-v3.js', read('ar-app/js/briefing-v3.js')]]) {
        assert.ok(!/\(NAVIGATOR\|NARRATOR\|RECORDER\|CRITIC\)|ΜΟΝΟ\\s\+\(ΠΛΟΗΓΟΣ/.test(src),
            'no inline copy of the pattern is left in ' + name);
    }
    // Run it over the catalogue, through the station page's own model.
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/role-marker.js'), ctx);
    vm.runInContext(MODEL, ctx);
    const M = ctx.MARSVET_BriefModel;
    let checked = 0;
    for (const s of STRINGS) {
        const [, role, lang] = s.id.split(' ');
        const loc = { content: { roleExclusiveInfo: { [role]: { [lang]: s.raw } } } };
        assert.equal(countMarkers(M.forRole(loc, role, lang).clueText), Math.max(0, countMarkers(s.raw) - 1),
            `${s.id}: the card loses its opening heading and keeps the rest`);
        assert.equal(countMarkers(M.forRole(loc, role, lang, { marker: 'all' }).clueText), 0,
            `${s.id}: the shared brief keeps none`);
        checked++;
    }
    assert.ok(checked >= 200, 'the walk checked ' + checked + ' pieces');
});

test('condition-system holds no copy of the marker pattern', () => {
    const CS = read('ar-app/js/condition-system.js');
    assert.ok(!/\(NAVIGATOR\|NARRATOR\|RECORDER\|CRITIC\)/.test(CS),
        'the fourth copy is gone as well');
});

test('every page that needs it loads it, before its consumers', () => {
    for (const [page, consumer] of [
        ['ar-app/index.html', 'js/condition-system.js'],
        ['ar-app/scene-viewer.html', 'js/condition-system.js'],
    ]) {
        const src = read(page);
        const mine = src.indexOf('js/role-marker.js');
        assert.notEqual(mine, -1, `${page} must load role-marker.js`);
        assert.ok(mine < src.indexOf(consumer), `${page}: it must precede ${consumer}`);
    }
    // The kit makes no calls into the module itself: hub.html loads it at page load, before the
    // kit loads js/brief-model.js, which reads it.
    const hubMine = HUB.indexOf('src="js/role-marker.js"');
    assert.ok(hubMine > 0 && hubMine < HUB.indexOf("cmLoadScript('js/brief-model.js')"),
        'hub.html must load it before the print code runs');
    assert.match(SW, /'\/js\/role-marker\.js',/, 'and offline students get it too');
});
