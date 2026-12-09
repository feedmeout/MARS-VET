/**
 * A shared key detail is never markup on the Story Timeline, and now never
 * on it at all.
 *
 * The hub's Scene Builder lets a teacher type a hotspot label and key detail
 * into plain textareas and saves them, joined, as
 * customScenarios/{id}.locations[].content.narrativePerspectives[role].keyDetail.
 * loadCustomScenarios overlays that document into SCENARIOS_DATA on every
 * student device in the class; RashomonNarrative hands the string on
 * verbatim; and renderTimelineAssembly interpolated `${entry.timeframe}` and
 * `${entry.keyDetail.substring(0, 80)}` straight into the timeline panel's
 * innerHTML. OBSERVED by lifting the method against fakes: a key detail of
 * 'Door: <img src=x onerror=alert(1)>' reached innerHTML byte for byte —
 * on every teammate's device, the moment that perspective was shared.
 *
 * Every other authored field on the student surface — scenario text, role
 * instructions, exclusive info, vocabulary — already goes through
 * _escapeHtml, so the raw keyDetail was a gap in the file's own rule, not a policy. The
 * catalogue carries no markup in any keyDetail/timeframe (none contains < or
 * >), and the Scene Builder writes plain text, so escaping changes nothing a
 * student was meant to see. Some built-in timeframe/keyDetail strings carry
 * a bare & or a double quote (the "F&B DEPARTMENT — …" timeframes among
 * them, "F&B department" since the 9 Dec 2026 cut), and many more carry an
 * apostrophe — all now ship as entities the browser paints identically.
 * Case 5 holds one of them as it read then, "F&B DEPARTMENT — The Staffing
 * Budget", and shows it still displays as F&B.
 *
 * The excerpt was TRUNCATED FIRST, THEN ESCAPED: the other order can cut an
 * entity in half and leave a dangling "&am" on screen.
 *
 * REWRITTEN when the timeline stopped printing perspective text at all.
 * The row now shows the sharer's role and a tick: the timeframe and key
 * detail are the sharer's private piece in the asymmetric arm, and the panel
 * is on every teammate's device (tests/unit/share-shows-role-only.test.mjs).
 * Cases 1, 2, 3, 5 and 6 pinned that the printed text was escaped; they now
 * pin that none of it, escaped or raw, reaches the panel, which is the
 * stronger guarantee the escaping existed for.
 *
 * The legacy asymmetric card in app.js (renderAsymmetricConditionContent,
 * which briefing-v2 overrides on index.html but which remains the fallback
 * if that script never lands) interpolated the same four perspective fields
 * raw; case 4 pins its escaping statically — the method's dependencies are
 * too wide to lift usefully. Deliberately NOT touched here: the equivalent
 * '<p>' + k.text + '</p>' in js/briefing-v2.js, which is a separate file.
 *
 * Fails against the tree before the escaping: cases 1 through 5 (5 of 6).
 * Against the tree before the role-only row: cases 1, 2, 3, 5 and 6.
 *
 * Rewritten 3 Dec 2026 for the v3 station page: the Story Timeline became
 * the team block (js/briefing-v3.js renderStrip, drawn by app.js
 * renderTimelineAssembly), and app.js keeps no legacy card of its own (its
 * renderAsymmetricConditionContent is a call into MarsBriefingV3.roleCard).
 * The old harness lifted renderTimelineAssembly alone, so once the method
 * drew through the module it returned an empty panel and cases 1 to 3
 * passed on nothing. The harness now runs the real pair (role-marker.js,
 * brief-model.js, briefing-v3.js and the method), with the shared
 * perspective both in the engine's assembled timeline and in the station's
 * own data, where the v3 page reads a piece from, and every case first
 * checks that the block was drawn. Cases 1, 2, 3 and 5: in class no part of
 * a shared perspective reaches the block, raw or escaped, and the tile names
 * the role. Case 4 runs the real role card with markup in all four fields.
 * Case 4b is new: the one place the v3 page does print a teammate's clock
 * and key detail, the open demo's opened piece (decision 17), escapes them,
 * and shows a long key detail whole (nothing is cut, so no entity can be cut
 * in half). Case 6: the count and the waiting tiles.
 *
 * Rewritten 7 Dec 2026 (reading load): the open demo's told tile no longer
 * opens to the whole piece. It says one line, the short piece or the
 * opening sentences of the key detail, and never the clock. Case 4b now
 * pins that line: escaped, cut only at a sentence end and before escaping.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): a class tile that carries
 * the teammate's piece fails cases 1, 2, 3 and 5; the key detail concatenated
 * without esc() fails cases 4 and 4b; the clock without esc() fails cases 4
 * and 4b; a waiting tile drawn as told fails case 6.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = read('ar-app/app.js');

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

const escape = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

/** role-marker.js, brief-model.js and briefing-v3.js in one realm, the team block's host stubbed. */
function page(extra = {}) {
    const blockBody = { innerHTML: '', querySelector: () => null };
    let built = false;
    const host = {
        hidden: true,
        set innerHTML(v) { built = /bv3-strip-body/.test(v); },
        querySelector: (sel) => (!built ? null : sel === '.bv3-strip-body' ? blockBody : sel === '.bv3-strip-live' ? { textContent: '' } : null),
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} }, Date,
        document: { addEventListener() {}, getElementById: (id) => (id === 'rashomon-timeline-panel' ? host : null) },
        ...extra,
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    return { ctx, drawn: () => (built ? blockBody.innerHTML : '') };
}

/**
 * Run the real renderTimelineAssembly, the Narrator's perspective shared,
 * seen on the Navigator's device, and return what the team block shows.
 * The perspective is in the engine's timeline entry (as RashomonNarrative
 * assembles it) and in the station's data (where the v3 page reads a piece).
 */
function renderTimeline(entry, { demo = false, clue = 'NARRATOR ONLY: Every table is booked tonight.' } = {}) {
    const location = { id: 'tl-loc', content: {
        roleExclusiveInfo: { narrator: { en: clue } },
        narrativePerspectives: { narrator: { timeframe: { en: entry.timeframe }, keyDetail: { en: entry.keyDetail } } },
    } };
    const p = page({
        ConditionSystem: { getCondition: () => 'AR_ASYMMETRIC', shouldShowTimelineAssembly: () => true },
        RashomonNarrative: {
            isActive: () => true,
            assemblePerspectives: () => ({
                timeline: [{ role: 'narrator', ...entry }],
                missingRoles: ['navigator', 'recorder', 'critic'],
                completeness: 25,
            }),
        },
        ...(demo ? { MARSVET_DEMO_SIMULATED_TEAM: true } : {}),
    });
    const fn = new Function('window', 'return function ' + body(APP, '    renderTimelineAssembly() {'));
    const app = {
        currentLanguage: 'en', currentRole: 'navigator', teamId: 'T1',
        currentScenario: { id: 'tl-01', locations: [location] }, currentLocationIndex: 0,
        _sharedInformation: () => false, _isGuestSolo: () => false,
        _rosterMembers: () => [], _getTeamSize: () => 4, _getEffectiveRoles: () => ['navigator'],
        _escapeHtml: escape,
    };
    fn(p.ctx).call(app);
    const html = p.drawn();
    assert.match(html, /<h2 id="bv3-strip-title"/, 'the team block is drawn');
    return html;
}

/** The Narrator's tile, as drawn. */
const narratorTile = (html) => (html.match(/<li class="bv3-tile[^"]*"[^>]*>(?:(?!<\/li>)[\s\S])*?<span>Narrator<\/span>(?:(?!<\/li>)[\s\S])*?<\/li>/) || [''])[0];

const PAYLOAD = '<img src=x onerror=alert(1)>';

test('case 1: a key detail carrying markup never reaches the team block, raw or escaped', () => {
    const html = renderTimeline({ timeframe: '12:15 PM', keyDetail: 'Door: ' + PAYLOAD });
    assert.ok(!html.includes(PAYLOAD), 'raw markup reached innerHTML');
    assert.ok(!html.includes('Door: '), 'the key detail is printed at all');
    assert.ok(!html.includes('&lt;img'), 'not even escaped');
});

test('case 2: nor does the timeframe', () => {
    const html = renderTimeline({ timeframe: '<b>12:15 PM</b>', keyDetail: 'plain' });
    assert.ok(!html.includes('<b>12:15 PM</b>'));
    assert.ok(!html.includes('12:15 PM'), 'the timeframe is printed at all');
});

test('case 3: no excerpt of the key detail is printed, at any length', () => {
    // The Story Timeline printed the first 80 characters. A short key detail
    // fitted whole, a long one was cut; neither appears now.
    for (const keyDetail of ['short one', 'x'.repeat(79) + '<' + 'y'.repeat(30)]) {
        const html = renderTimeline({ timeframe: 'T', keyDetail });
        assert.ok(!html.includes(keyDetail.slice(0, 9)), 'an excerpt reached the team block');
        assert.ok(!html.includes(keyDetail.slice(-9)), 'or its end');
    }
});

test('case 4: the role card escapes all four perspective fields', () => {
    const p = page();
    const html = p.ctx.MarsBriefingV3.roleCard({
        currentLanguage: 'en', currentRole: 'narrator', currentLocationIndex: 0, currentScenario: { id: 'tl-01' },
        _getEffectiveRoles: () => ['narrator'], _isGuestSolo: () => false,
    }, { content: { narrativePerspectives: { narrator: {
        timeframe: { en: 'T ' + PAYLOAD }, witness: { en: 'W ' + PAYLOAD }, scene: { en: 'S ' + PAYLOAD }, keyDetail: { en: 'K ' + PAYLOAD },
    } } } });
    assert.ok(!html.includes('<img'), 'a field reached the card as markup');
    for (const f of ['T', 'W', 'S', 'K']) assert.ok(html.includes(f + ' ' + escape(PAYLOAD)), f + ' is shown as text');
    // app.js draws the card through the module and nowhere else.
    assert.match(APP, /renderAsymmetricConditionContent\(location, roleName\) \{\s*return window\.MarsBriefingV3 \? window\.MarsBriefingV3\.roleCard\(this, location\) : '';\s*\}/);
});

test('case 4b: in the open demo a told teammate says one line, escaped, and never their clock', () => {
    // The open demo's told tile carries one line of what the teammate said:
    // their piece when it is short, else the opening sentences of their key
    // detail (js/briefing-v3.js saidLine). Escaped there; the clock is never
    // printed, and a long key detail is cut at a sentence end before it is
    // escaped, so no entity is cut in half.
    const short = renderTimeline({ timeframe: '12:15 ' + PAYLOAD, keyDetail: 'Door: open.' }, { demo: true, clue: 'NARRATOR ONLY: Door: ' + PAYLOAD });
    assert.ok(!short.includes('<img'), 'markup reached the said line');
    assert.ok(short.includes('<q class="bv3-said-line">Door: ' + escape(PAYLOAD) + '</q>'), 'the short piece, as text');
    assert.ok(!short.includes('12:15'), 'the clock is not printed');
    const longClue = 'NARRATOR ONLY: ' + Array(40).fill('word').join(' ') + '.';
    const keyDetail = 'Door: ' + PAYLOAD + ' & more. ' + Array(40).fill('tail').join(' ') + '.';
    const long = renderTimeline({ timeframe: 'T', keyDetail }, { demo: true, clue: longClue });
    assert.ok(long.includes('<q class="bv3-said-line">Door: ' + escape(PAYLOAD) + ' &amp; more.</q>'), 'a long piece says its key detail\'s first sentence, escaped once');
    assert.ok(!long.includes('tail tail'), 'and stops at the sentence end');
    assert.ok(!/&am(?!p;)|&l(?!t;)/.test(long), 'no entity cut in half');
});

test('case 5: a real catalogue timeframe is not shown either; the role is', () => {
    const html = renderTimeline({ timeframe: 'F&B DEPARTMENT — The Staffing Budget', keyDetail: 'ok' });
    assert.ok(!html.includes('F&amp;B DEPARTMENT') && !html.includes('F&B DEPARTMENT'));
    const tile = narratorTile(html);
    assert.ok(tile, 'the tile names the role that shared');
    assert.match(tile, /<span>Told<\/span>/);
});

test('case 6: the count and the waiting tiles are right; the told tile is the role and a tick', () => {
    const html = renderTimeline({ timeframe: '12:15 PM', keyDetail: 'The door was open.' });
    assert.ok(html.includes('1 of 4 told'));
    assert.ok(!html.includes('12:15 PM'));
    assert.ok(!html.includes('The door was open.'));
    assert.match(narratorTile(html), /<span class="bv3-tile-state"><span class="micon micon-check" aria-hidden="true"><\/span><span>Told<\/span><\/span>/);
    assert.doesNotMatch(narratorTile(html), /<button|bv3-strip-piece/, 'and opens nothing in class');
    for (const name of ['Navigator', 'Recorder', 'Critic']) {
        const tile = (html.match(new RegExp('<li class="bv3-tile[^"]*"[^>]*>(?:(?!</li>)[\\s\\S])*?<span>' + name + '</span>(?:(?!</li>)[\\s\\S])*?</li>')) || [''])[0];
        assert.match(tile, /<span>Not yet<\/span>/, name + ' waits');
    }
});
