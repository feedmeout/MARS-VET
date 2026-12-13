/**
 * "Split print flow into 'print once (reusable)' vs 'print this week'."
 *
 * The paper-condition kit already KNEW the split. Its assembly guide is page 1
 * and says, in the teacher's own language:
 *
 *   "Print ONCE per class (reusable): the ROLE DECK + WORD BANK sheet. Cut …
 *    laminate if you can, and reuse them every week."
 *   "[Each week] for each station … the case mat … the report sheet … After
 *    the stations come the EVIDENCE SLIPS."
 *
 * But there was ONE Print button, and it printed everything. So a teacher
 * following their own cover page had no way to ask for less than the whole
 * kit: every week cost a fresh role deck and word bank that the guide had just
 * told them to laminate and keep.
 *
 * THE SPLIT IS READ FROM THE GUIDE, NOT INVENTED. CM_SUBSETS maps the sheets'
 * existing `data-cm` markers onto the two runs the guide already describes, so
 * the buttons and the cover page cannot disagree.
 *
 * The guide page goes with `once` and the whole kit, but NOT with the weekly
 * run: it was laminated on the first print, and reprinting a full cover page
 * every week is precisely the waste the row is about.
 *
 * BEHAVIOURAL: the real subset filter runs against real generated sheet
 * markup, so the assertions are about which pages come out of the printer.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const HUB = read('ar-app/hub.html');
const HUB_I18N = read('ar-app/js/hub-i18n.js');

/** The real CM_SUBSETS table, lifted. */
function subsets() {
    const at = HUB.indexOf('const CM_SUBSETS = {');
    assert.notEqual(at, -1, 'CM_SUBSETS not found — renamed?');
    const end = HUB.indexOf('};', at);
    return new Function(HUB.slice(at, end + 2) + '\nreturn CM_SUBSETS;')();
}

/** Apply the subset rule the way printCaseMatsWindow does. */
const kept = (sheets, subset) => {
    const want = subsets()[subset] || null;
    return want ? sheets.filter(s => want.indexOf(s) !== -1) : sheets.slice();
};

// A generated A4 kit for a two-station scenario, in the order the generator
// pushes them (guide unshifted to the front). The observer coding sheets
// (one per station, js/observer-codes.js) come last: teacher pages, weekly.
const A4_KIT = ['guide', 'mat', 'desk', 'report', 'mat', 'desk', 'report',
                'deck', 'slips', 'slips', 'observer', 'observer'];

// ---------------------------------------------------------------------------
// The two runs.
// ---------------------------------------------------------------------------

test('"print once" is the reusable deck, and nothing students write on', () => {
    const out = kept(A4_KIT, 'once');
    assert.deepEqual(out, ['guide', 'deck']);
    for (const consumable of ['mat', 'desk', 'report', 'slips']) {
        assert.ok(!out.includes(consumable), consumable + ' is a weekly page');
    }
});

test('"print this week" is exactly the pages students write on, and the teacher\'s coding sheets', () => {
    const out = kept(A4_KIT, 'week');
    assert.deepEqual(out, ['mat', 'desk', 'report', 'mat', 'desk', 'report', 'slips', 'slips',
        'observer', 'observer']);
    assert.ok(!out.includes('deck'), 'the laminated deck must not reprint every week');
});

test('the weekly run does NOT reprint the cover page', () => {
    // The teacher laminated it on the first print. A full guide page every
    // week is the waste the row is about.
    assert.ok(!kept(A4_KIT, 'week').includes('guide'));
});

test('the two runs together are the whole kit, with nothing lost', () => {
    // The property that matters most: a teacher who prints once + weekly must
    // hold every page the old single button gave them.
    const union = kept(A4_KIT, 'once').concat(kept(A4_KIT, 'week'));
    for (const sheet of A4_KIT) {
        assert.ok(union.includes(sheet), sheet + ' fell out of both runs');
    }
});

test('and nothing is in BOTH runs', () => {
    // Overlap would mean the teacher pays for the same page twice, which is
    // the bug wearing the fix as a disguise.
    const once = subsets().once, week = subsets().week;
    for (const s of once) assert.ok(!week.includes(s), s + ' is in both runs');
});

test('the default button still prints everything', () => {
    // A first run must stay one press. `all` is null — unfiltered.
    assert.equal(subsets().all, null);
    assert.deepEqual(kept(A4_KIT, 'all'), A4_KIT);
    assert.deepEqual(kept(A4_KIT, undefined), A4_KIT);
});

test('an unknown subset falls back to the whole kit', () => {
    // Never print a silently-empty set because a caller passed a typo.
    assert.deepEqual(kept(A4_KIT, 'weekly'), A4_KIT);
    assert.deepEqual(kept(A4_KIT, ''), A4_KIT);
});

test('the A3 kit splits too', () => {
    // A3 has no separate desk sheet — the mat is combined. The split must not
    // assume the A4 sheet set.
    const a3 = ['guide', 'mat', 'report', 'deck', 'slips', 'observer'];
    assert.deepEqual(kept(a3, 'once'), ['guide', 'deck']);
    assert.deepEqual(kept(a3, 'week'), ['mat', 'report', 'slips', 'observer']);
});

// ---------------------------------------------------------------------------
// The split matches the kit's own guide.
// ---------------------------------------------------------------------------

test('the guide really does name the deck as the reusable sheet', () => {
    // If the guide's wording ever changes, the buttons must be re-read against
    // it rather than silently drifting.
    //
    // The fix moved the WORD BANK out of the ONCE sentence and into the weekly one.
    // The bank is pooled from the SELECTED SCENARIO, and the weeks teach
    // almost disjoint vocabularies, so "laminate it and reuse it every week"
    // handed paper teams week one's terms for the whole study. The role deck
    // is still the reusable half, which is what the test is really pinning.
    // See word-bank-is-weekly.test.mjs for the measured overlap.
    assert.match(HUB, /kitGuideOnceHdr:\{ en: 'Print ONCE per class \(reusable\)'/);
    assert.match(HUB, /kitGuideOnce:\s*\{ en: 'The ROLE DECK sheet\./);
});

test('and the weekly pages as the word bank, mats, reports and slips', () => {
    assert.match(HUB, /kitGuideWeek:\s*\{ en: 'The WORD BANK for the week’s scenario/);
    assert.match(HUB, /① the case mat/);
    assert.match(HUB, /the report sheet/);
    assert.match(HUB, /EVIDENCE SLIPS/);
});

test('every generated sheet marker is accounted for', () => {
    // A new sheet type added later must land in a run rather than vanish from
    // both — the failure mode a hand-listed subset invites.
    const markers = new Set(
        (HUB.match(/data-cm="(\w+)"/g) || []).map(m => m.replace(/data-cm="|"/g, '')));
    const known = new Set([...subsets().once, ...subsets().week]);
    for (const m of markers) {
        assert.ok(known.has(m), `sheet type "${m}" is in neither print run`);
    }
});

// ---------------------------------------------------------------------------
// Wiring and safety.
// ---------------------------------------------------------------------------

test('the buttons pass the subset through', () => {
    assert.match(HUB, /data-on-click="printPhysicalCards\('once'\)"/);
    assert.match(HUB, /data-on-click="printPhysicalCards\('week'\)"/);
    assert.match(HUB, /data-on-click="printPhysicalCards\(\)"/, 'and the whole-kit button takes none');
});

test('filtering happens on a CLONE, never on the preview', () => {
    // A "Print weekly pages" that emptied the on-screen preview would look
    // like it had deleted the teacher's kit.
    const at = HUB.indexOf('function printCaseMatsWindow(output, subset)');
    assert.notEqual(at, -1);
    const body = HUB.slice(at, at + 1600);
    assert.match(body, /const scratch = document\.createElement\('div'\);/);
    assert.match(body, /scratch\.innerHTML = output\.innerHTML;/);
    assert.ok(!/output\.querySelectorAll\('\.cm-sheet'\)\)\.forEach\(\(sheet\) => \{[\s\S]{0,80}remove\(\)/.test(body),
        'the live output must never be mutated');
});

test('an empty run says so instead of opening a blank window', () => {
    // A blank print window reads as the browser having failed — the same
    // class the fix corrected for the blocked pop-up.
    const at = HUB.indexOf('function printCaseMatsWindow(output, subset)');
    const body = HUB.slice(at, at + 1600);
    assert.match(body, /if \(!scratch\.querySelector\('\.cm-sheet'\)\) \{/);
    assert.match(body, /hub\.pm\.print\.nothingInRun/);
    const iGuard = body.indexOf("!scratch.querySelector('.cm-sheet')");
    const iOpen = body.indexOf('window.open');
    assert.ok(iGuard < iOpen, 'the guard must precede opening the window');
});

test('the printed body is the FILTERED html', () => {
    // The one line that would make every button print everything again.
    assert.match(HUB, /<body class="\$\{paper === 'a3' \? 'cm-a3' : 'cm-a4'\}">\$\{bodyHtml\}<\/body>/);
});

test('the pop-up-blocked guard still fires', () => {
    const at = HUB.indexOf('function printCaseMatsWindow(output, subset)');
    const body = HUB.slice(at, at + 2400);
    assert.match(body, /if \(!printWindow\) \{/);
    assert.match(body, /hub\.print\.popupBlocked/);
});

// ---------------------------------------------------------------------------
// Strings.
// ---------------------------------------------------------------------------

test('every new label exists in EN and EL', () => {
    for (const key of ['hub.pm.btn.printCards', 'hub.pm.btn.printOnce', 'hub.pm.btn.printOnce.title',
                       'hub.pm.btn.printWeek', 'hub.pm.btn.printWeek.title',
                       'hub.pm.print.generateFirst', 'hub.pm.print.nothingInRun']) {
        const at = HUB_I18N.indexOf(`'${key}':`);
        assert.notEqual(at, -1, key + ' is not defined');
        const entry = HUB_I18N.slice(at, at + 700);
        assert.match(entry, /en: '/, key + ' needs English');
        assert.match(entry, /el: '/, key + ' needs Greek');
    }
});

test('the hard-coded alert became a translatable string', () => {
    // "Please generate the cards first" was raw English on a bilingual
    // surface. Picked up while touching the same function.
    assert.match(HUB, /hubT\('hub\.pm\.print\.generateFirst'/);
    assert.ok(!/mvAlert\('Please generate the cards first before printing\.'\)/.test(HUB));
});

test('the whole-kit button no longer says just "Print Cards"', () => {
    // With three print buttons, the old label stops meaning anything.
    assert.match(HUB, /data-i18n="hub\.pm\.btn\.printCards">Print whole kit</);
});
