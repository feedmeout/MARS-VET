/**
 * The briefing card's structure: headings, joined controls, and no repeated or
 * contradictory lines.
 *
 * 1. HEADINGS. The role name (the card's title) and the sections are real
 *    headings, so a student using VoiceOver or TalkBack can move between
 *    sections on a card whose entire job is "here is what to read, here is what
 *    to do".
 *
 * 2. NO ORPHAN TAB ROLES. Nothing is a tab: no tab, tablist or tabpanel role is
 *    drawn anywhere, and the two controls that do open something (a word chip, a
 *    demo teammate's piece) are buttons whose aria-controls names a region that
 *    is in the same output.
 *
 * 3. THE TIMEFRAME PRINTS ONCE. headWhen is taken from the first perspective, so
 *    on a single-role card the header and the Read column must not show the same
 *    string one under the other.
 *
 * 4. THE LOCK LINE SAYS ONE THING. "Private to you — share it with your team"
 *    would say two opposite things in one line, at the top of the card, in a
 *    second language, under time pressure. The lock line says only that the card
 *    is private; the telling is asked for by its own heading and by the share
 *    button in the team block.
 *
 * Layout: a heading brings a user-agent margin with it, and the structure must
 * not shift the appearance, so briefing-v3.css carries explicit margin resets
 * (case 4).
 *
 * The outline is pinned on the rendered output of the real renderer
 * (js/briefing-v3.js, briefing-v3.css), not on source strings: the role name is
 * the h2, "Tell your team", "Key detail" and "Your job" are h3 (h4 under a
 * role's own h3 on a seat of two roles), the shared brief, the team block and the
 * words open with their own h2, no level is skipped and every heading closes.
 * The timeframe prints once (in the card's header, or in each role's head on a
 * seat of two), and a solo lock line does not name the team.
 *
 * Mutations that must fail: the role name as an h3 fails cases 1 to 3; a heading
 * left open fails cases 1 and 2; an h5 for the key detail fails cases 1 and 3; a
 * heading margin reset removed fails case 4; a role="tab" on the word chips
 * fails case 5; aria-controls naming a missing region fails case 6; the clock
 * printed in the single card's piece too fails case 7; "share it with your team"
 * in the lock line fails case 8; a solo lock line that names the team fails case
 * 10.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const CSS = read('ar-app/briefing-v3.css');

/** The catalogue, the brief model and the v3 renderer in one realm. */
function realm() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js', 'js/scenario-normalize.js',
        'js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    const all = [];
    for (const sector of Object.keys(ctx.SCENARIOS_DATA)) {
        for (const s of ctx.SCENARIOS_DATA[sector].scenarios) { ctx.MARSVET_normalizeScenarioShape(s); all.push(s); }
    }
    return { M: ctx.MARSVET_BriefModel, V: ctx.MarsBriefingV3, scenarios: all };
}
const { M, V, scenarios } = realm();
// The condenser station of hvac-01: since the 9 Dec cut it is one of the stations
// where every role still has a job, so the card draws every heading.
const LOC = scenarios.find((s) => s.id === 'hvac-refrigeration-01').locations[1];

/** Every fragment the station page draws, in both languages, each as one string. */
function fragments(lang) {
    const one = (r) => M.forRole(LOC, r, lang);
    const tiles = ['navigator', 'narrator', 'recorder', 'critic'].map((r, i) => ({
        role: r, state: i < 2 ? 'told' : 'waiting', mine: r === 'recorder', piece: i === 0 ? one(r) : null,
    }));
    return {
        card: V.html.card({ lang, models: [one('navigator')] }),
        merged: V.html.card({ lang, models: [one('recorder'), one('critic')] }),
        solo: V.html.card({ lang, models: [one('critic')], solo: true }),
        brief: V.html.teamBrief({ lang, models: M.order(LOC).map((r) => M.forRole(LOC, r, lang, { marker: 'all' })), mine: ['narrator'] }),
        strip: V.html.strip({ lang, demo: true, tiles, button: { id: 'share-info-btn-0', done: false, label: 'x', role: 'recorder' } }),
        words: V.html.words({ lang, items: [{ term: 'superheat', def: 'd1' }, { term: 'hunting', def: 'd2' }], open: 0 }),
    };
}
const headings = (html) => [...html.matchAll(/<(\/?)h([1-6])\b[^>]*>/g)].map((m) => ({ close: !!m[1], level: Number(m[2]) }));
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// ── 1. a real outline ───────────────────────────────────────────────────────

test('the card emits real headings', () => {
    const f = fragments('en');
    assert.match(f.card, /<h2 id="bv3-card-name" class="bv3-card-name">[\s\S]*?Navigator[\s\S]*?<\/h2>/, "the role name is the card's title");
    assert.match(f.card, /<h3 class="bv3-h">Tell your team<\/h3>/);
    assert.match(f.card, /<h3 class="bv3-key-h">[\s\S]*?Key detail<\/h3>/);
    assert.match(f.card, /<h3 class="bv3-h bv3-job-h">Your job<\/h3>/);
    assert.match(f.card, /aria-labelledby="bv3-card-name"/, 'the card is named by its heading');
    // A seat of two roles: each role a section of the card, its parts under it.
    assert.match(f.merged, /<h3 class="bv3-piece-role">[\s\S]*?Recorder[\s\S]*?<\/h3>/);
    assert.match(f.merged, /<h4 class="bv3-h">Tell your team<\/h4>/);
    assert.match(f.merged, /<h4 class="bv3-key-h">[\s\S]*?Key detail<\/h4>/);
    assert.match(f.merged, /<h3 class="bv3-h bv3-job-h">Your jobs<\/h3>/);
    // The other blocks of the page each open with their own h2.
    assert.match(f.brief, /<h2 id="bv3-brief-title" class="bv3-brief-title">Team brief<\/h2>/);
    assert.match(f.strip, /<h2 id="bv3-strip-title" class="bv3-strip-title">Team pieces<\/h2>/);
    assert.match(f.words, /<h2 id="bv3-words-title" class="bv3-words-title">Words<\/h2>/);
});

test('every heading it opens, it closes', () => {
    // A stray </div> after an <h3> is invisible until a screen reader or a
    // layout engine disagrees about where the section ended.
    for (const lang of ['en', 'el']) {
        for (const [name, html] of Object.entries(fragments(lang))) {
            for (const level of [2, 3, 4]) {
                const hs = headings(html).filter((h) => h.level === level);
                const open = hs.filter((h) => !h.close).length;
                const close = hs.filter((h) => h.close).length;
                assert.equal(open, close, `${name} ${lang} h${level}: ${open} opened, ${close} closed`);
            }
        }
    }
});

test('no level is skipped', () => {
    for (const lang of ['en', 'el']) {
        for (const [name, html] of Object.entries(fragments(lang))) {
            const levels = headings(html).filter((h) => !h.close).map((h) => h.level);
            assert.equal(levels[0], 2, `${name}: the block is not the page — h2 is its top`);
            assert.ok(!levels.some((l) => l === 1 || l > 4), `${name}: nothing needs to go deeper than h4 (${levels.join(',')})`);
            levels.forEach((l, i) => {
                if (i) assert.ok(l <= levels[i - 1] + 1, `${name} ${lang}: a level is skipped (${levels.join(',')})`);
            });
        }
    }
});

test('the CSS resets the margin a heading brings with it', () => {
    // Without the reset a heading shifts the layout: each sits on the
    // card's own spacing, not the user agent's.
    const rule = (sel) => {
        const at = CSS.indexOf('\n' + sel + ' {');
        assert.notEqual(at, -1, sel + ' has a rule of its own');
        return CSS.slice(at, CSS.indexOf('}', at));
    };
    assert.match(rule('.bv3-card-name'), /margin: 0;/);
    assert.match(rule('.bv3-h'), /margin: 0 0 6px;/);
    assert.match(rule('.bv3-key-h'), /margin: 0 0 2px;/);
    assert.match(rule('.bv3-piece-role'), /margin: 0;/);
    assert.match(rule('.bv3-brief-title'), /margin: 0;/);
    assert.match(CSS, /\.bv3-strip-title,\s*\.bv3-words-title \{\s*margin: 0;/);
});

// ── 2. nothing is a tab ─────────────────────────────────────────────────────

test('no tab, tablist or tabpanel is drawn anywhere on the page', () => {
    // The card had two tabs ("Your job" / "Read"); the page has none, and a
    // lone tab role with nothing to switch between would be a lie.
    for (const lang of ['en', 'el']) {
        for (const [name, html] of Object.entries(fragments(lang))) {
            assert.doesNotMatch(html, /role="tab(list|panel)?"/, `${name} ${lang}`);
            assert.doesNotMatch(html, /tabindex="-1"/, `${name}: no roving tab stop either`);
        }
    }
});

test('what opens something names what it opens, and that region is drawn with it', () => {
    // The successor of "each tab names its panel, and each panel its tab":
    // a demo teammate's piece and a word's meaning are opened by buttons.
    const f = fragments('en');
    const controls = (html) => [...html.matchAll(/<button\b[^>]*aria-controls="([^"]+)"[^>]*>/g)];
    const strip = controls(f.strip);
    assert.ok(strip.length >= 1, 'the demo strip has a piece to open');
    for (const m of strip) {
        assert.match(m[0], /aria-expanded="(true|false)"/);
        assert.match(f.strip, new RegExp('<div class="bv3-strip-piece" id="' + m[1] + '" hidden>'), m[1] + ' is drawn, closed');
    }
    const words = controls(f.words);
    assert.equal(words.length, 2);
    for (const m of words) {
        assert.match(m[0], /aria-expanded="(true|false)"/);
        assert.ok(f.words.includes('id="' + m[1] + '"'), m[1] + ' is drawn');
    }
    assert.match(f.words, /<div id="bv3-word-def" class="bv3-def" aria-live="polite">/, 'and announced when it changes');
});

// ── 3 & 4. the two content defects ──────────────────────────────────────────

test('the timeframe is not printed twice', () => {
    // As the renderer escapes it (& < > " and ').
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const once = (html, s) => html.split(esc(s)).length - 1;
    const nav = M.forRole(LOC, 'navigator', 'en');
    assert.ok(nav.when, 'the premise: the station gives the Navigator a timeframe');
    assert.equal(once(fragments('en').card, nav.when), 1, 'a single-role card shows the clock once, in its header');
    const rec = M.forRole(LOC, 'recorder', 'en');
    const cri = M.forRole(LOC, 'critic', 'en');
    const merged = fragments('en').merged;
    assert.equal(once(merged, rec.when), 1, 'a seat of two: each clock once, under its role');
    assert.equal(once(merged, cri.when), 1);
});

test('the header line no longer contradicts itself', () => {
    for (const lang of ['en', 'el']) {
        const card = fragments(lang).card;
        const lock = (card.match(/<p class="bv3-lock">[\s\S]*?<\/p>/) || [''])[0];
        assert.ok(lock, 'the card says whose it is');
        assert.ok(!/share|team|μοιρ|ομάδα/i.test(text(lock)), 'the contradiction is back: ' + text(lock));
    }
    assert.ok(V.T.lock.en && V.T.lock.el, 'still in both languages');
});

test('the sharing instruction is still made, where it belongs', () => {
    // Taking it out of the header is only right because the page says it
    // properly elsewhere: the heading over the clue, and the share button in
    // the team block (read, see, then tell). If those go, the line has to
    // come back.
    const f = fragments('en');
    assert.match(f.card, />Tell your team</);
    assert.equal(V.T.share.en, 'Mark shared with my team');
    const strip = V.html.strip({ lang: 'en', tiles: null, button: { id: 'share-info-btn-0', done: false, label: V.T.share.en, role: 'navigator' } });
    assert.match(strip, />Mark shared with my team<\/button>/);
});

test('the solo variant still mentions no team', () => {
    // The neighbouring decision the change had to not break.
    for (const key of ['lockSolo', 'tellSolo']) {
        const entry = V.T[key];
        assert.ok(entry && entry.en && entry.el, key + ' is gone');
        assert.ok(!/team|ομάδα/i.test(entry.en + ' ' + entry.el), key + ' now mentions a team: ' + JSON.stringify(entry));
    }
    for (const lang of ['en', 'el']) {
        const solo = text(fragments(lang).solo);
        assert.ok(solo.includes(V.T.lockSolo[lang]) && solo.includes(V.T.tellSolo[lang]), lang + ': the solo card uses both');
        assert.ok(!solo.includes(V.T.tell[lang]), lang + ': and not the team heading');
    }
});
