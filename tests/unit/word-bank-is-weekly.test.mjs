/**
 * A station's words are on that station's report, and nothing tells a teacher
 * to keep them for another week.
 *
 * The weeks teach almost no word twice. Measured over the shipped catalogue,
 * terms shared with week 1:
 *
 *     hvac    01->02  0/10   01->03  0/10   01->04  0/8    01->05  0/16   01->06  0/16
 *     tourism 01->02  0/16   01->03  0/16   01->04  1/16   01->05  1/16   01->06  0/16
 *
 * The first kit printed one list for the whole scenario on the sheet its guide
 * said to laminate and use every week, which handed paper teams week 1's words
 * for the whole course; the AR arm has each week's words in its cards. A list on
 * a page of its own followed, cut into four, a quarter in each student's hand.
 * The set prints each station's words beside the form the team writes in, all of
 * them, for all four (tests/unit/print-set-four-sides.test.mjs checks them
 * one by one).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, repoSource, fn } from './source.mjs';
import { liftConstExpression } from '../../scripts/prescene-sources.mjs';
import { catalogue, normalized, printSet, all, labels } from './print-set.mjs';

const HUB = hubSource();
// The older stories keep their words elsewhere in the data; the repair the hub runs first puts them in place.
const SCENARIOS = catalogue().map(normalized);
const tl = (o) => (typeof o === 'string' ? o : ((o && (o.en || o.el)) || ''));
const termsOf = (locations) => new Set((locations || []).flatMap((loc) => (((loc.content || {}).vocabulary) || []).map((v) => tl(v.term).toLowerCase()).filter(Boolean)));

test('the premise: each week teaches different words', () => {
    let compared = 0;
    for (const sector of ['hvac', 'tourism']) {
        const list = SCENARIOS.filter((s) => s.id.startsWith(sector) && s.week >= 1);
        const base = list.find((s) => s.week === 1);
        const baseTerms = termsOf(base.locations);
        assert.ok(baseTerms.size >= 8, `${sector} week 1 carries its words`);
        for (const s of list) {
            const terms = termsOf(s.locations);
            if (s === base || !terms.size) continue;
            const shared = [...terms].filter((t) => baseTerms.has(t)).length;
            assert.ok(shared <= 1, `${s.id}: week 1's words cover ${shared}/${terms.size} of it`);
            compared++;
        }
    }
    assert.ok(compared >= 9, 'weeks compared: ' + compared);
});

test('a team has each station\'s words whole, on its own report, and no list to cut up or keep', async () => {
    for (const s of SCENARIOS) {
        const set = await printSet(s, {});
        s.locations.forEach((loc, i) => {
            const report = set.find((x) => x.kind === 'report' && x.station === i + 1);
            const printed = all(report.html, 'cm-wbterm').map((t) => t.split(' — ')[0].toLowerCase());
            assert.deepEqual(printed, [...termsOf([loc])], `${s.id} station ${i + 1}`);
        });
        assert.ok(!set.some((x) => /^(wordbank|deck|guide)$/.test(x.kind)), s.id);
    }
});

test('no text of the set or of the hub tells a teacher to laminate or to reuse a sheet', () => {
    const words = /laminat|reusable|reuse|πλαστικοποι|επαναχρησιμοποι/i;
    assert.doesNotMatch(JSON.stringify(labels()), words, 'the sheets');
    assert.doesNotMatch(fn(HUB, 'generateCaseMats') + liftConstExpression(HUB, 'CM_ROLE_META'), words, 'the generator');
    const table = repoSource('ar-app/js/hub-i18n.js');
    for (const m of table.matchAll(/'(hub\.(?:pm|help\.rc)\.[^']+)':\s*\{([\s\S]*?)\}/g)) assert.doesNotMatch(m[2], words, m[1]);
});
