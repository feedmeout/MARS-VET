/**
 * KEY DETAIL is its own box now, not a block hidden inside a tab.
 *
 * Screenshots from live use (2026-08) put it plainly: "the key detail to be a
 * separate box, just like we have the — for example — vocabulary box." Until
 * now the briefing renderer put the key detail INSIDE the Read tab of the
 * role card, which means the one fact the briefing most needs a student to
 * hold was invisible until the second tab was opened — and the card lands on
 * "Your job" by design.
 *
 * The box renders as a SIBLING of .bv2-card, wearing the location screen's
 * own .content-panel / .panel-header classes, so it looks exactly like the
 * Vocabulary panel beside it and the two cannot drift apart visually. The
 * heading keeps an earlier fix's .bv2-ktab identity (a real heading), at h3 — a section
 * of the page now, not a subsection of the Read column.
 *
 * Fails against the unmodified tree: cases 1 through 6 (6 of 7).
 *
 * Rewritten 3 Dec 2026 for the v3 station page (js/briefing-v3.js): the
 * key detail is inside the card again, on purpose. The 2026-08 decision
 * made it a separate box because a tab hid it; the v3 card has no tabs, so
 * the clue, the key detail and the job are all in view at once, and the
 * owner's review of the card (3 Dec 2026) put the key detail in it, under
 * the clue, on the role's tint with the role-colour bar, in regular weight.
 * The property the box existed for is what is pinned now: the key detail is
 * always visible (no tab, no fold, nothing hidden), it is a real section with
 * its own heading, it sits after the clue and before the job, a seat of two
 * roles shows each role's key detail under that role's name, a perspective
 * holding only a key detail still shows it, and app.js wraps the card in a
 * plain box (no legacy frame around the card's own).
 *
 * Checked by mutation (3 Dec 2026, scratch copy): the key detail drawn
 * after the job fails cases 1, 3 and 5; its heading as a plain div fails
 * cases 2 and 4; the key block marked hidden fails cases 1 to 6; the key
 * detail in bold fails case 4; every piece showing the first role's key
 * detail fails case 5; a key detail dropped when the clue is empty fails
 * case 6; a legacy frame put back around the card in showRoleActions fails
 * case 7.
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
const CSS = read('ar-app/briefing-v3.css');

/** Run the real card (brief-model.js + briefing-v3.js) for the roles a seat holds. */
function render({ roles = ['narrator'], perspectives, clues } = {}) {
    const ctx = { console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    const location = { content: {
        narrativePerspectives: perspectives || {},
        roleExclusiveInfo: clues || Object.fromEntries(roles.map((r) => [r, { en: r.toUpperCase() + ' ONLY: The ' + r + ' clue.\nA second line.' }])),
        roleInstructions: Object.fromEntries(roles.map((r) => [r, { en: 'Do the ' + r + ' job.' }])),
    } };
    const app = {
        currentRole: roles[0], currentLanguage: 'en', currentLocationIndex: 0, currentScenario: { id: 'week-1' },
        _getEffectiveRoles: () => roles, _isGuestSolo: () => false,
    };
    return ctx.MarsBriefingV3.roleCard(app, location);
}

const P = (over = {}) => ({
    timeframe: { en: '12:15 PM — THE CUSTOMER COMPLAINT' },
    witness: { en: 'Nikos Stavros, the restaurant manager, calling…' },
    scene: { en: 'The kitchen is in full swing.' },
    keyDetail: { en: 'You have been propping the cooler door open with a crate.' },
    ...over,
});
const keyBlocks = (html) => [...html.matchAll(/<div class="bv3-key">([\s\S]*?)<\/div>/g)].map((m) => m[1]);

test('case 1: the key detail is in the card, after the clue and before the job', () => {
    const html = render({ perspectives: { narrator: P() } });
    assert.match(html, /^<article class="bv3-card/);
    const cardEnd = html.lastIndexOf('</article>');
    const at = html.indexOf('<div class="bv3-key">');
    assert.ok(at !== -1 && at < cardEnd, 'inside the card, not a box beside it');
    assert.ok(html.indexOf('class="bv3-clue-box"') < at, 'after the clue');
    assert.ok(at < html.indexOf('class="bv3-job"'), 'and before the job');
});

test('case 2: it is a section of the card with its own heading', () => {
    const html = render({ perspectives: { narrator: P() } });
    assert.match(html, /<div class="bv3-key"><h3 class="bv3-key-h"><span class="micon micon-key" aria-hidden="true"><\/span>Key detail<\/h3><p>/);
});

test('case 3: nothing hides it: no tab, no fold, no hidden region', () => {
    const html = render({ perspectives: { narrator: P() } });
    assert.doesNotMatch(html, /role="tab|<details|<summary|\shidden[\s>=]/, 'the card hides nothing');
    for (const m of html.matchAll(/<(\w+)\b([^>]*)aria-hidden="true"/g)) {
        assert.match(m[0], /^<span class="micon /, 'only the icons are hidden from a screen reader: ' + m[0]);
    }
    const at = html.indexOf('<div class="bv3-key">');
    const before = html.slice(0, at);
    // Every element still open around the key detail is the card or its piece.
    const open = [...before.matchAll(/<(article|div|section)\b([^>]*)>/g)].length - [...before.matchAll(/<\/(article|div|section)>/g)].length;
    assert.equal(open, 2, 'it sits directly in the piece, in the card');
    assert.doesNotMatch(CSS, /\.bv3-key\s*\{[^}]*display:\s*none/, 'and no rule takes it out of view');
});

test('case 4: the detail text is in the block, on the role\'s tint, in regular weight', () => {
    const html = render({ perspectives: { narrator: P() } });
    const [box] = keyBlocks(html);
    assert.ok(box.includes('propping the cooler door open'), 'the fact itself');
    const rule = (sel) => CSS.slice(CSS.indexOf('\n' + sel + ' {'), CSS.indexOf('}', CSS.indexOf('\n' + sel + ' {')));
    assert.match(rule('.bv3-key'), /border-left: 4px solid var\(--ink\);/, 'the role-colour bar');
    assert.match(rule('.bv3-key'), /background: var\(--tint\);/, 'on the role\'s tint');
    assert.match(rule('.bv3-key p'), /font-weight: 400;/, 'regular weight, not a second shout');
});

test('case 5: merged roles keep their attribution', () => {
    const html = render({
        roles: ['recorder', 'critic'],
        perspectives: {
            recorder: P({ keyDetail: { en: 'The recorder fact.' } }),
            critic: P({ keyDetail: { en: 'The critic fact.' } }),
        },
    });
    const pieces = [...html.matchAll(/<div class="bv3-piece" data-role="(\w+)"[\s\S]*?(?=<div class="bv3-piece"|<div class="bv3-job">)/g)];
    assert.deepEqual(pieces.map((m) => m[1]), ['recorder', 'critic'], 'one piece per role, in order');
    assert.match(pieces[0][0], /Recorder<\/span><\/h3>[\s\S]*The recorder fact\./, 'the Recorder\'s fact under the Recorder');
    assert.match(pieces[1][0], /Critic<\/span><\/h3>[\s\S]*The critic fact\./, 'the Critic\'s fact under the Critic');
    assert.ok(!pieces[0][0].includes('The critic fact.') && !pieces[1][0].includes('The recorder fact.'));
    assert.equal(keyBlocks(html).length, 2);
});

test('case 6: a keyDetail-only perspective still gets its key detail, and no empty block', () => {
    // A perspective whose only content is the key detail (a Scene Builder
    // scene) must not leave empty shells for the parts it lacks.
    const html = render({
        perspectives: { narrator: { timeframe: null, witness: null, scene: null, keyDetail: { en: 'Only this.' } } },
        clues: {},
    });
    assert.ok(html.includes('Only this.'), 'the fact renders');
    assert.equal(keyBlocks(html).length, 1, 'in its block');
    assert.ok(!html.includes('bv3-who') && !html.includes('bv3-clue-box') && !html.includes('bv3-clock'),
        'and no empty who line, clue or clock is left behind');
});

test('case 7: app.js wraps the card in a plain box, with no legacy frame', () => {
    // showRoleActions used to wrap innerContent in a legacy frame unless it
    // detected the v2 card. The v3 card and brief draw their own frame and
    // heading; the wrapper is a plain box whatever is in it.
    const APP = read('ar-app/app.js');
    const at = APP.indexOf('\n    showRoleActions() {');
    const fn = APP.slice(at, APP.indexOf('\n    }\n', at));
    assert.match(fn, /const roleContent = '<div class="role-card">' \+ innerContent \+ '<\/div>';/);
    assert.doesNotMatch(fn, /indexOf\('class="bv[23]-card"'\)/, 'no detection, no second frame');
    assert.match(CSS, /#ar-screen \.role-specific-content > \.role-card \{\s*background: transparent;\s*border: 0;\s*box-shadow: none;/,
        'and the box draws no frame of its own');
});
