/**
 * Three surfaces about sharing, and what each one recorded.
 *
 * All three turned out to be about the RESEARCH DATA rather than about pixels,
 * which is why they are one row.
 *
 * ── The contribution panel was built and thrown away, every time ──────
 *
 *     const roleContributions = document.querySelector('.role-contributions');
 *     if (roleContributions) { roleContributions.appendChild(contributionBtns); }
 *
 * No element ever carries `.role-contributions`. app-styles.css DOES still
 * define rules for the class — orphaned along with whatever feature once used
 * it, and precisely what made the class look like a live mount point. But nothing in
 * any page, script or template applies it, so the query returned null on every
 * writing task ever rendered, the guard swallowed it, and the panel was
 * discarded.
 *
 * (A first version of the premise test asserted the class appeared NOWHERE and
 * failed on that CSS. The lesson is the row's own: a styled selector is not a
 * mounted one, and querySelector only cares about the latter.)
 *
 * That also makes the comment three lines above it false. It says the CASES
 * turn-taking analytics "keep flowing through the contribution buttons", and no
 * student has ever been able to press one. For the three non-Recorder roles,
 * whose contribution is otherwise invisible to the study, those buttons ARE the
 * measurement.
 *
 * ── The guest share button was not a no-op, which is worse ────────────
 *
 * markInfoShared() fires CASES.trackInfoSharing and
 * RashomonNarrative.markPerspectiveShared. A guest is an untracked SOLO user
 * with no teammates — so pressing "Mark shared with my team" wrote an act
 * of sharing BETWEEN TEAMMATES into the dataset for a student who has none.
 * The button is removed for solo students; the briefing content stays, because
 * the content is theirs. Only the team framing goes.
 *
 * ── The dead code is not the finding ─────────────────────────────────
 *
 * Six unreachable members removed. But they were the only things that could
 * ever set `selectedMethod`, so they were the only way an info-sharing event
 * could carry a method other than the default — and both surviving call sites
 * pass the literal 'described_it'.
 *
 * So `method` is 'described_it' for EVERY info-sharing event the study has
 * recorded. A constant in the dataset, not a variable.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const APP = read('ar-app/app.js');
const COLLAB = read('ar-app/js/collaboration-ui.js');
const BV2 = read('ar-app/js/briefing-v2.js');

/** Every source file a page could load, for exists-anywhere checks. */
function allSources() {
    const out = [];
    (function walk(dir) {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === '.git' || name.startsWith('.')) continue;
            const p = join(dir, name);
            const st = statSync(p);
            if (st.isDirectory()) walk(p);
            else if (/\.(js|html|css|mjs)$/.test(name)) out.push(p);
        }
    })(resolve(repo, 'ar-app'));
    return out;
}

// ---------------------------------------------------------------------------
// The panel is GONE, removed by design.
// ---------------------------------------------------------------------------
//
// The header below records that "Track Your Contribution" was built
// and thrown away on every writing task, because it mounted into a
// `.role-contributions` element that no page carries. The fix corrected the mount —
// which is what finally put the four self-report buttons in front of students.
//
// Seen in the product, the judgement was: it costs students
// time and attention mid-writing-task and returns them nothing. Removed
// whole — builder, click handler, sessionStorage state, styling helper, and
// the orphaned CSS that made the dead mount point look live.
//
// It costs the study nothing. `recordContribution` was the only caller of
// CASES.trackCollaborativeContribution from the buttons, but
// trackTypingActivity calls it too (collaboration-ui.js), so
// `collaborative_contribution` and turn-taking events still flow — from
// typing, which is where the real signal always was.

// Comments are stripped before the assertions below: the files deliberately
// EXPLAIN the removal, and the explanation naming the thing removed must not
// read as the thing still being there. LINE comments first — several files
// carry `/*` inside prose and a block-first strip eats the file.
const codeOnly = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

test('no trace of the contribution panel remains in the shipped code', () => {
    for (const [name, src] of [['app.js', codeOnly(APP)], ['collaboration-ui.js', codeOnly(COLLAB)]]) {
        assert.doesNotMatch(src, /createContributionButtons/, `${name} still builds it`);
        assert.doesNotMatch(src, /track-your-contribution-panel/, `${name} still references it`);
        assert.doesNotMatch(src, /Track Your Contribution/, `${name} still labels it`);
        assert.doesNotMatch(src, /_readContributionState|_writeContributionState/,
            `${name} still carries its state helpers`);
        assert.doesNotMatch(src, /_applyContributionButtonStyle|_contributionStorageKey/,
            `${name} still carries its styling/storage helpers`);
        assert.doesNotMatch(src, /recordContribution\s*\(/, `${name} still records button taps`);
    }
});

test('the orphaned CSS went with it', () => {
    // An earlier fix's own lesson: styled-but-unused CSS is what made a dead mount point
    // look live. Leaving it behind would set the next reader the same trap.
    const css = readFileSync(resolve(repo, 'ar-app/app-styles.css'), 'utf8');
    assert.doesNotMatch(css, /\.role-contributions/, 'the dead rules must go too');
});

test('nothing in any page or script builds the panel any more', () => {
    const hits = allSources().filter((p) => {
        const s = codeOnly(readFileSync(p, 'utf8'));
        return /track-your-contribution|createContributionButtons|Track Your Contribution/.test(s);
    });
    assert.deepEqual(hits, [], 'these files still reference the removed panel');
});

test('the study keeps its contribution signal, from typing', () => {
    // The removal must not quietly cost the research a measure. The typing
    // path is the surviving source and must stay wired.
    assert.match(COLLAB, /window\.CASES\.trackCollaborativeContribution\(role, 'typing'/,
        'typing must still emit collaborative_contribution');
    assert.match(COLLAB, /recordTurn\(role, 'typing'\)/, 'and still record a turn');
    assert.match(APP, /window\.CollabUI\.trackTypingActivity\(this\.currentRole, textarea\.value\)/,
        'app.js must still feed it');
});

// ---------------------------------------------------------------------------
// A solo student is not asked to share with a team.
// ---------------------------------------------------------------------------

/** The real solo predicate, lifted. */
function isSoloFn() {
    const at = BV2.indexOf('function isSolo(app) {');
    assert.notEqual(at, -1, 'isSolo not found');
    const end = BV2.indexOf('\n  }', at);
    return new Function('return (' + BV2.slice(at, end + 4) + ')')();
}

test('solo is decided by the app, and fails safe', () => {
    const isSolo = isSoloFn();
    assert.equal(isSolo({ _isGuestSolo: () => true }), true);
    assert.equal(isSolo({ _isGuestSolo: () => false }), false);
    // A briefing card must never crash on a partly-built app. Failing to
    // "not solo" keeps the existing team behaviour, which is the safe default.
    assert.equal(isSolo({}), false);
    assert.equal(isSolo(null), false);
    assert.equal(isSolo({ _isGuestSolo: () => { throw new Error('boom'); } }), false);
});

test('a solo student gets NO share button', () => {
    // The finding. The button is not cosmetic — see the analytics test below.
    const at = BV2.indexOf('if (isSolo(app)) {');
    assert.notEqual(at, -1, 'the solo branch is missing');
    const body = BV2.slice(at, BV2.indexOf('} else if (alreadyShared)', at));
    assert.match(body, /shareBtnHTML = '';/);
});

test('the solo branch is checked BEFORE the already-shared branch', () => {
    // Otherwise a solo student who somehow has a share recorded would get the
    // disabled "✓ Shared!" button — still a team affordance.
    const iSolo = BV2.indexOf('if (isSolo(app)) {');
    const iAlready = BV2.indexOf('} else if (alreadyShared) {');
    assert.ok(iSolo !== -1 && iAlready !== -1 && iSolo < iAlready);
});

test('a team student still gets the button', () => {
    // The row must not remove the affordance the study depends on.
    assert.match(BV2, /onclick="window\.app\.markInfoShared\(\)"/);
});

test('both team-framing strings have a solo variant, EN and EL', () => {
    for (const key of ['privateSolo', 'toShareSolo']) {
        const at = BV2.indexOf(key + ':');
        assert.notEqual(at, -1, key + ' is not defined');
        // Bounded to the CURRENT entry: a fixed byte window ran into the next key
        // and matched its text instead.
        const entry = BV2.slice(at, BV2.indexOf('}', at) + 1);
        assert.match(entry, /en: '/, key + ' needs English');
        assert.match(entry, /el: '/, key + ' needs Greek');
        assert.ok(!/team|ομάδα/i.test(entry), key + ' still mentions a team: ' + entry);
    }
});

test('and both are actually used at their call sites', () => {
    assert.match(BV2, /isSolo\(app\) \? T\.privateSolo : T\.privateLine/);
    assert.match(BV2, /isSolo\(app\) \? T\.toShareSolo : T\.toShare/);
});

test('the solo student keeps the CONTENT', () => {
    // Their role-exclusive info is their briefing, not a team artefact. Only
    // the framing changes — the exclusive-info block is outside the branch.
    // Anchored on the ASSIGNMENT, not on the element it opens with.
    // The anchor pinned `shareHTML = '<div class="bv2-kick bv2-kick-share">` and
    // broke when that label became a real <h3> — while the property it
    // exists for (the exclusive-info block is outside the solo branch) was
    // untouched. The tag was never the point.
    // Anchored on the share heading's CLASS, which is what identifies the share
    // block, rather than on the element that carries it — `shareHTML = ` on
    // its own matches the `var shareHTML = '';` declaration far above, and
    // the old anchor pinned a <div> that has since become a real <h3>.
    const at = BV2.indexOf('bv2-kick bv2-kick-share');
    assert.notEqual(at, -1, 'the share heading is gone');
    assert.match(BV2.slice(at, at + 320), /bv2-share-info.*exHTML/s);
});

test('markInfoShared really does write research data', () => {
    // The reason removing the button matters. If the button ever became a genuine
    // no-op, the row would be cosmetic — it is not.
    const at = APP.indexOf('markInfoShared() {');
    const body = APP.slice(at, at + 1600);
    assert.match(body, /window\.CASES\.trackInfoSharing\(/);
    assert.match(body, /RashomonNarrative\.markPerspectiveShared\(/);
});

// ---------------------------------------------------------------------------
// The dead selector is gone, and the constant is on the record.
// ---------------------------------------------------------------------------

test('every unreachable member is removed', () => {
    for (const name of ['createShareConfirmation', 'selectSharingMethod', 'confirmInfoShared',
                        'getMethodLabel', 'showShareFeedback', 'createPerspectiveShareUI']) {
        assert.ok(!new RegExp('^    ' + name + '\\(', 'm').test(COLLAB),
            name + ' is still defined');
    }
});

test('nothing anywhere still calls them', () => {
    // A leftover onclick in some HTML would now be a ReferenceError in front
    // of a student — the exact shape of lesson (i).
    const names = ['createShareConfirmation', 'selectSharingMethod', 'confirmInfoShared',
                   'getMethodLabel', 'showShareFeedback', 'createPerspectiveShareUI'];
    for (const p of allSources()) {
        const s = readFileSync(p, 'utf8');
        for (const n of names) {
            assert.ok(!new RegExp('\\b(CollabUI|this)\\.' + n + '\\s*\\(').test(s),
                p + ' still calls ' + n);
        }
    }
});

test('the orphaned styles went with them', () => {
    assert.ok(!/\.sharing-method-btn\s*[{:]/.test(COLLAB));
    assert.ok(!/\.rashomon-share-method-btn\s*[{:]/.test(COLLAB));
    assert.ok(!/\.sharing-method-selector\s*\{/.test(COLLAB));
});

test('what survives still works', () => {
    // The deletion sat between two members that were kept; a bad cut would
    // have taken one of them. Both are referenced elsewhere in the test file, but
    // neither is reachable today: no surface mounts #collab-status-panel or
    // #rashomon-timeline-assembly, and their only callers are guarded on
    // those elements already existing (collab-status-panel-unmounted
    // pins the first). The check is a cut detector, not a claim that they render.
    assert.match(COLLAB, /^    createCollabStatusPanel\(locationIndex\) \{/m);
    assert.match(COLLAB, /^    createTimelineAssemblyPanel\(assembledTimeline\) \{/m);
    assert.match(COLLAB, /panel\.className = 'rashomon-timeline-assembly-panel';/);
});

test('method is a CONSTANT — every live call site passes described_it', () => {
    // The finding itself. If a future change introduces a real selector, the test
    // fails and the note below has to be rewritten — which is the point.
    const live = [];
    for (const p of allSources()) {
        const s = readFileSync(p, 'utf8');
        for (const m of s.matchAll(/trackInfoSharing\(\s*([^)]*)\)/gs)) live.push([p, m[1]]);
        for (const m of s.matchAll(/markPerspectiveShared\(\s*([^)]*)\)/gs)) live.push([p, m[1]]);
    }
    const withMethod = live.filter(([, args]) => /,/.test(args));
    assert.ok(withMethod.length >= 2, 'expected at least the two app.js call sites');
    for (const [p, args] of withMethod) {
        // Either the literal, or a `method`/`sharingMethod` parameter forwarded
        // from a caller that itself received the literal.
        assert.ok(/'described_it'/.test(args) || /\b(method|sharingMethod)\b/.test(args),
            p + ' passes an unexpected sharing method: ' + args.replace(/\s+/g, ' ').slice(0, 90));
    }
});

test('the constant is written down where the code used to be', () => {
    // A deletion that removes the evidence is how a finding gets lost. The
    // note is the deliverable; the diff is just cleanup.
    // Anchored on the method note itself, not the CSS note further up — a
    // byte window from there never reached the method note.
    const at = COLLAB.indexOf('The share-method selector and its toast');
    assert.notEqual(at, -1, 'the removal is not explained anywhere');
    const note = COLLAB.slice(at, COLLAB.indexOf('*/', at));
    assert.match(note, /described_it/);
    assert.match(note, /CONSTANT in the dataset, not a variable/);
});
