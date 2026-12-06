/**
 * The briefing card's structure, a repeated complaint from live use.
 * Four defects, all found by reading the renderer, all measurable.
 *
 * 1. IT HAD NO HEADINGS AT ALL. Not one h1-h6 in the component. The role name
 *    — the card's title — was a div. So were "What to do", "What to share
 *    with your team", "The report you hold" and "KEY DETAIL". A student using
 *    VoiceOver or TalkBack got one undifferentiated run of text with no way to
 *    move between sections, on a card whose entire job is "here is what to
 *    read, here is what to do". That is not a bad structure; it is the absence
 *    of one.
 *
 * 2. THE TABS AND PANELS WERE NOT JOINED. role="tab" and role="tabpanel" were
 *    both present and nothing connected them — the panels carried a bare
 *    aria-label instead of pointing at their tab. Assistive tech was told
 *    "here is a tab" and "here is a tab panel" without being told which
 *    belonged to which. The tablist was also two separate tab stops, which is
 *    not the pattern the markup was claiming to be.
 *
 * 3. THE TIMEFRAME PRINTED TWICE. headWhen is taken from the first
 *    perspective, so on a single-role card the header and the Read column
 *    showed the same string one under the other.
 *
 * 4. "Private to you — share it with your team" — two opposite things in one
 *    line, at the top of the card, in a second language, under time pressure.
 *    Both halves are true of DIFFERENT things, and the second already has a
 *    section headed "What to share with your team" and a button reading "Mark
 *    shared with my team". Saying it a third time, contradictorily, in the
 *    header is what made it read as nonsense.
 *
 * MEASURED in a browser at 390px, the real renderer through the real
 * stylesheet (14/14):
 *
 *                              before     after
 *   heading elements           0          H2, H3, H4 — no level skipped
 *   tab → panel links          none       both, ids matching both ways
 *   tab stops in the strip     2          1 (roving tabindex)
 *   timeframe renders          twice      once
 *   card title y-offset        17px       17px   ← the appearance did not move
 *
 * That last row is the point of the exercise: a heading brings a user-agent
 * margin with it, and the whole change would have been a regression if the
 * layout had shifted. briefing-v2.css carries explicit margin resets for it.
 *
 * NOT DONE, deliberately: a visual redesign. The complaint may also be
 * aesthetic, but inventing a layout to be judged by eye would be expensive
 * guesswork. The change fixes what can be demonstrated to be wrong.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const BV2 = read('ar-app/js/briefing-v2.js');
const CSS = read('ar-app/briefing-v2.css');

/** Strip comments — the test file's prose quotes the strings under test. */
function code(s) {
    return s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

// ── 1. a real outline ───────────────────────────────────────────────────────

test('the card emits real headings', () => {
    const src = code(BV2);
    assert.match(src, /<h2 class="bv2-name">/, "the role name is the card's title");
    assert.match(src, /<h3 class="bv2-kick">' \+ L\(app, T\.todo\)/, '"What to do"');
    assert.match(src, /<h3 class="bv2-kick">' \+ L\(app, T\.report\)/, '"The report you hold"');
    assert.match(src, /<h3 class="bv2-kick bv2-kick-share">/, '"What to share…"');
    // KEY DETAIL moved OUT of the Read tab into its own sibling box
    // (a product decision), so its heading is a section title of the page now,
    // not a subsection of the Read column: h4 became h3. The heading itself
    // — the thing the test exists to protect — is still a real heading.
    assert.match(src, /<h3 class="bv2-ktab">/, '"KEY DETAIL"');
    assert.match(src, /<h4 class="bv2-rolesec-head">/, 'the per-role task section');
});

test('every heading it opens, it closes', () => {
    // A stray </div> after an <h3> is invisible until a screen reader or a
    // layout engine disagrees about where the section ended.
    const src = code(BV2);
    for (const tag of ['h2', 'h3', 'h4']) {
        const open = (src.match(new RegExp('<' + tag + '[ >]', 'g')) || []).length;
        const close = (src.match(new RegExp('</' + tag + '>', 'g')) || []).length;
        assert.equal(open, close, tag + ': ' + open + ' opened, ' + close + ' closed');
    }
});

test('no level is skipped', () => {
    const src = code(BV2);
    assert.ok(!/<h1[ >]/.test(src), 'the card is not the page — h2 is its top');
    assert.ok(!/<h5[ >]|<h6[ >]/.test(src), 'nothing needs to go that deep here');
});

test('the CSS resets the margin a heading brings with it', () => {
    // Without the reset the whole change is a layout regression. Measured: the
    // card title still sits at y=17 inside the card, exactly as before.
    assert.match(CSS, /\.bv2-name\{ margin:0;/);
    assert.match(CSS, /\.bv2-rolesec-head\{[^}]*margin:0 0 7px;/);
    // The ktab sits in the key box's flex .panel-header now, where any
    // margin would knock the title off the header's centreline: full reset.
    assert.match(CSS, /\.bv2-ktab\{[^}]*margin:0;/);
    assert.match(CSS, /\.bv2-kick\{[^}]*margin:0 0 10px;/,
        'this one already had a full shorthand — it must keep it');
});

// ── 2. the tabs mean something ──────────────────────────────────────────────

test('each tab names the panel it controls', () => {
    const src = code(BV2);
    assert.match(src, /id="bv2-tab-job"[^']*aria-controls="bv2-panel-job"/);
    assert.match(src, /id="bv2-tab-read"[^']*aria-controls="bv2-panel-read"/);
});

test('and each panel points back at its tab', () => {
    const src = code(BV2);
    assert.match(src, /id="bv2-panel-job" aria-labelledby="bv2-tab-job"/);
    assert.match(src, /id="bv2-panel-read" aria-labelledby="bv2-tab-read"/);
    // aria-labelledby REPLACES the duplicated aria-label: two copies of the
    // same string are two things that can disagree.
    assert.ok(!/jobLabel = showTabs \? ' aria-label=/.test(src),
        'the duplicated panel label is back');
});

test('the tab semantics still only appear WITH a tab strip', () => {
    // A lone tabpanel with nothing to switch between is a lie, and the
    // renderer already knew that. Adding ids must not have widened it.
    const src = code(BV2);
    assert.match(src, /var panelRole = showTabs \? ' role="tabpanel"' : '';/);
    assert.match(src, /var jobLabel = showTabs \?/);
    assert.match(src, /var readLabel = showTabs \?/);
});

test('the tablist is one tab stop, and applyTab keeps it that way', () => {
    const src = code(BV2);
    assert.match(src, /data-bv2-tab="job"/);
    assert.match(src, /tabindex="0"[^']*data-bv2-tab="job"/, 'the selected tab is reachable');
    assert.match(src, /tabindex="-1"[^']*data-bv2-tab="read"/, 'the other is not');
    // Moved in the SAME place as aria-selected, so the click path and
    // restoreTab cannot drift apart — the reason that was centralised.
    const at = src.indexOf('function applyTab');
    const fn = src.slice(at, src.indexOf('\n  }', at));
    assert.match(fn, /setAttribute\('tabindex', '-1'\)/);
    assert.match(fn, /setAttribute\('tabindex', '0'\)/);
});

// ── 3 & 4. the two content defects ──────────────────────────────────────────

test('the timeframe is not printed twice', () => {
    const src = code(BV2);
    assert.match(src, /if \(p\.timeframe && p\.timeframe !== headWhen\) \{/,
        'headWhen comes from the first perspective, so a single-role card '
        + 'showed the same string in the header and again below it');
});

test('the header line no longer contradicts itself', () => {
    const at = BV2.indexOf("privateLine:");
    assert.notEqual(at, -1);
    const line = BV2.slice(at, BV2.indexOf('\n', at));
    assert.ok(!/share it with your team|μοιράσου το με την ομάδα/.test(line),
        'the contradiction is back: ' + line.trim());
    assert.match(line, /en: '/, 'still needs English');
    assert.match(line, /el: '/, 'still needs Greek');
});

test('the sharing instruction is still made, where it belongs', () => {
    // Removing it from the header is only right because the card says it
    // properly elsewhere. If those go, the header line has to come back.
    const src = code(BV2);
    assert.match(src, /toShare:\s*\{ en: 'What to share with your team'/);
    assert.match(src, /shareBtn:\s*\{ en: 'Mark shared with my team'/);
    assert.match(src, /L\(app, isSolo\(app\) \? T\.toShareSolo : T\.toShare\)/,
        'the share heading must still render');
});

test('the solo variant still mentions no team', () => {
    // The neighbouring decision the change had to not break.
    for (const key of ['privateSolo', 'toShareSolo']) {
        const at = BV2.indexOf(key + ':');
        assert.notEqual(at, -1, key + ' is gone');
        const entry = BV2.slice(at, BV2.indexOf('}', at) + 1);
        assert.ok(!/team|ομάδα/i.test(entry), key + ' now mentions a team: ' + entry);
    }
    assert.match(BV2, /isSolo\(app\) \? T\.privateSolo : T\.privateLine/);
});
