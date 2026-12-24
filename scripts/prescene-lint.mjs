#!/usr/bin/env node
/**
 * prescene-lint — the checker for the texts a student reads at a station
 * before the AR scene (the pre-scene rewrite: the pre-scene plan, its
 * addendum and the hand-off spec, which wins). The limits are those of the
 * reading cut set (seam PRESCENE-TEXT-V2): a
 * student meets at most 90 words before the scene, a Symmetric brief at most
 * 150, no sentence runs past 15 words (a key detail's first sentence, which
 * the open demo says as one line, past 20), a piece a teammate tells holds
 * at most two numbers and speaks in the two frames «My record shows…» and
 * «It does not show…», and decision options are short.
 *
 * Nothing here changes a file in the repository. It reads a scenarios-data.js
 * and reports.
 *
 * MODES
 *
 *   Candidate: lint a scenarios-data.js against a base.
 *     node scripts/prescene-lint.mjs --candidate <scenarios-data.js>
 *          [--base <path or git ref>]       default: HEAD's ar-app/scenarios-data.js
 *          [--facts <dir>]                  the patches folder: <dir>/<scenarioId>/facts.json
 *                                           (and conflicts.md beside it)
 *          [--answerability <file>]         a saved baseline (see below); without
 *                                           it the base is measured live
 *          [--scenario <id>]...             check only these scenarios' stations
 *     Every difference from the base must sit at an allowed address (list in
 *     ALLOWED below); every station with a change gets every check.
 *
 *   Catalogue: lint the current catalogue (or --data <file>) with no base.
 *     node scripts/prescene-lint.mjs --catalogue [--scenario <id>]...
 *          [--facts <dir>] [--answerability <file>]
 *     Runs every check that needs no base, over every station, and prints the
 *     averages tools/count.mjs prints, so the two can be cross-checked.
 *
 *   Answerability baseline:
 *     node scripts/prescene-lint.mjs --write-answerability <out.json> [--base <path or ref>]
 *     For every non-null writingTask.scaffolding.*.answers[i], where an
 *     answer can be found: the fixed sources (hotspots, scene config, scene
 *     art, vocabulary, decision points) and the station's pre-scene texts.
 *
 *   Common: --json <file> writes the full result; --brief prints the summary
 *   only; --repo <dir> reads the app's code from another checkout.
 *   Exit 0 when there is no error, 1 on any error, 2 on a usage error (an
 *   unknown argument, or a --scenario that names no scenario of the data).
 *
 * WHAT IS COUNTED
 *
 *   A word is a whitespace-separated token holding a letter or a digit. A
 *   clue is counted as the student sees it: without its role marker
 *   (role-marker.js stripLeading, as the card strips it). The student's page
 *   is the station line plus the role's six fields as the role card shows
 *   them (js/brief-model.js forRole): timeframe, witness, scene, clue
 *   (roleExclusiveInfo), keyDetail and job (roleInstructions, or
 *   roleSpecificInstructions where the station keeps the legacy key), a
 *   witness or scene line the clue already holds printed once (SAID-ONCE).
 *   The Symmetric brief is the station line plus all four pieces and jobs as
 *   the shared brief shows them (forRole with every marker stripped).
 *   Sentences end at . ! ? … (and the Greek question mark ; in EL) and at a
 *   line break; the timeframe is not a sentence. A title ("Mr.", "Dr.") or
 *   "e.g." never ends one; a time or list abbreviation ("p.m.", «μ.μ.»,
 *   «π.μ.», "etc.") ends one only when the next word starts with a capital.
 *
 * CHECKS (E = error, W = warning), by the code the report prints
 *
 *   address E  a difference outside the allowed addresses (candidate)
 *   shape   E  an allowed value that is not { en, el } strings; keyInformation
 *              rewritten rather than deleted; the two subject copies of a
 *              scenario (week0-ministry-01) differing
 *   missing E  the station line, or a role's timeframe, clue or key detail,
 *              empty in EN or EL (a witness, scene or job line may be empty:
 *              the card then shows none)
 *   budget-field, budget-student, budget-symmetric E   words per field; per
 *              student page (cap 90, EN and EL; the mean against 70 is
 *              printed); per Symmetric brief (cap 150, EN and EL)
 *   sentence-long, sentence-mean E   none over 15 words (a key detail's first
 *              sentence: 20); page mean 12 or fewer
 *   clue-lines E  heading up to 8 words (a first line ending in ":"), then at
 *              most 4 lines of at most 15 words, separated by \n
 *   frames  E  the clue's lines open with the two speaking frames: one with
 *              "My record shows" («Το αρχείο μου δείχνει»), one with "It does
 *              not show" («Δεν δείχνει»)
 *   piece-numbers E  more than two numbers in what a role tells (who, scene,
 *              clue and key detail as the card shows them; a code such as
 *              R-410A is a name, not a number; the timeframe is the piece's
 *              time, not told)
 *   key-info E  a station that keeps keyInformation: its panel shows before
 *              the scene, beside the station's texts (delete it)
 *   option  E  a decision option over 15 words (EL 17), or a sentence of one
 *              over 15; EN and EL with different numbers
 *   marker  E  the clue opens with its own role marker once (role-marker.js),
 *              written "NAVIGATOR ONLY: " (one space) with the first line on
 *              the same line, and in the base's form (candidate)
 *   numbers E  the same numbers in EN and EL, field by field
 *   range-dash E  a range written "3–5" (the grading extractor cuts it)
 *   copy    E  the rules of tests/audit-copy.mjs, on the English. A Week 0
 *              piece is read without its pinned frame, as app.js
 *              _teamWordedPiece words it for the team: the closing "Share
 *              this with your team." (and its Greek forms) and the opening
 *              "Your torn piece of … reads:" are the plan's and the code's
 *              words, not the writer's (the same for greek-plural)
 *   screen-control E  a text naming the AR view, a control or the app
 *   kit-deAR E  the printed kit would rewrite the station line (hub.html deAR)
 *   kit-job E/W  the job under the card's and the printed set's task split
 *              (js/brief-model.js jobSteps): one clean item (W for a
 *              clean "1. … 2. …" list of two)
 *   terms-empty, terms-unique E  the grading terms app.js mines from each
 *              clue: none, or fewer than two facts that only this role's
 *              clue gives. Unique is tested the grader's way (hasTerm of
 *              js/cases-framework.js): a term another role's clue earns is
 *              not unique ("12" beside "7:12"). Weak terms (terms-junk) do
 *              not count, and a number counts once whatever its spellings
 *              ("12,408", mined as "12" and "408", and «12.408»)
 *   facts-keep, facts-gone, facts-shape E  the fact ledger (--facts). A token
 *              matches case- and accent-insensitively on word boundaries
 *              («Σάββατο» is not in «Σαββατοκύριακο»); a token ending in *
 *              matches a word start («Σαββάτ*»); a number keeps its digits
 *              whole and a number with a unit matches as one ("45 km")
 *   answerability E  an answer the base held only in this station's texts
 *              that no text holds now (a number with its unit after it, or
 *              a currency on either side: "€46", "46 €")
 *   conflicts W  a changed character note (<id>:characters[n].keyInfo or
 *              .description, alignment only: no budget, but the copy rules,
 *              EN/EL numbers) that the scenario's conflicts.md, beside its
 *              facts.json, does not name
 *   terms-name W  a term only one role has that is a character's name
 *              (characters[].name/nameEl, first name or surname, EN or EL):
 *              every report names the characters, so the credit is free
 *   greek-plural, greek-latin, terms-junk, number-shared W  heuristics:
 *              polite plural, English left in the Greek, weak grading terms,
 *              a number of two or more digits in two roles' clues
 *
 * DECISIONS THE PLAN LEFT OPEN (the stricter reading was taken)
 *
 *   - EL field budgets are EN x 1.1, rounded; the clue's line limits scale
 *     the same way (heading 9, line 17), the line count does not (4). The
 *     page caps (90 and 150) and the sentence limits are the same in both
 *     languages: a Greek student meets the Greek text.
 *   - The mean sentence length is checked per student page; a field's own
 *     mean is printed, not enforced.
 *   - The copy rules of tests/audit-copy.mjs run on the English texts as
 *     they stand: its `demonstrative` rule flags every "this"/"these".
 *   - A job must give exactly one clean item under the kit's split (SPEC);
 *     two clean items from "1. … 2. …" numbering pass with a warning (the
 *     brief allowed one or two). Anything the split cuts wrongly is an error.
 *   - Numbers are compared EN against EL as digit groups with their
 *     separators removed, so "€3,000" and "3.000 €" agree and "7:30" and
 *     "19:30" do not.
 *   - Facts with home `introduction` are checked for presence only: the
 *     introduction is shown in the scene, not on the student's station page.
 *     A scene-only or dropped fact must leave the introduction too (SPEC: all
 *     of the station's new pre-scene texts).
 *   - In a candidate the introduction and the description are checked when
 *     they were rewritten; in the catalogue, always.
 *
 * The app's code (role markers, grading terms, kit text handling, copy rules,
 * answer matching) is read from the source files at run time: see
 * scripts/prescene-sources.mjs.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
    repoPaths, parseScenariosData, loadRoleMarker, loadAnswerModules, loadNormalizer,
    loadTermExtractor, loadKitText, loadCopyRules, loadGreekPlural, loadSceneConfigs,
    loadTeamWorded, loadGraderHasTerm, svgText, loadBriefModel,
} from './prescene-sources.mjs';

export const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
export const ROLE_FIELDS = ['timeframe', 'witness', 'scene', 'clue', 'keyDetail', 'job'];
const LANGS = ['en', 'el'];

/**
 * Words per field, EN (the hand-off spec, as cut).
 * EL = EN x 1.1, rounded. `option` is a decision option's text.
 */
export const BUDGET = {
    station: 20, timeframe: 5, witness: 10, scene: 15, clue: 32, keyDetail: 20, job: 15,
    introduction: 45, description: 30, option: 15,
};
export const EL_FACTOR = 1.1;
/** Station line + one role's six fields, as the role card shows them. */
export const STUDENT_CAP = { en: 90, el: 90 };
export const STUDENT_TARGET = 70;
/** Station line + the four pieces and jobs, as the shared brief shows them. */
export const SYMMETRIC_CAP = { en: 150, el: 150 };
export const SENTENCE = { mean: 12, max: 15 };
/** A key detail's first sentence: the open demo says it as one line. */
export const KEY_FIRST = 20;
/** Numbers in what a role tells. */
export const PIECE_NUMBERS = 2;
export const CLUE = { heading: 8, lines: 4, lineWords: 15 };
/** The two speaking frames a clue's lines open with. */
export const FRAMES = {
    en: { shows: 'My record shows', not: 'It does not show' },
    el: { shows: 'Το αρχείο μου δείχνει', not: 'Δεν δείχνει' },
};
/** The fields a role must have; a witness, scene or job line may be empty. */
const REQUIRED = new Set(['timeframe', 'clue', 'keyDetail']);

export function budgetFor(field, lang) {
    const b = BUDGET[field];
    return lang === 'el' ? Math.round(b * EL_FACTOR) : b;
}
const scaled = (n, lang) => (lang === 'el' ? Math.round(n * EL_FACTOR) : n);

const MARKER_WORDS = {
    en: { navigator: 'NAVIGATOR ONLY', narrator: 'NARRATOR ONLY', recorder: 'RECORDER ONLY', critic: 'CRITIC ONLY' },
    el: { navigator: 'ΜΟΝΟ ΠΛΟΗΓΟΣ', narrator: 'ΜΟΝΟ ΑΦΗΓΗΤΗΣ', recorder: 'ΜΟΝΟ ΚΑΤΑΓΡΑΦΕΑΣ', critic: 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ' },
};

/**
 * Interface wording: the station page's own controls and instructions to
 * use them. The labels are the student page's (js/login-i18n.js ar.nav.*,
 * the share button "Mark shared with my team"); a story that names a CCTV
 * screen or a panic button is not caught, a text that sends the student to
 * a control is.
 */
export const SCREEN_CONTROLS = [
    { re: /\bAR\b/, why: 'names the AR view (interface wording)' },
    { re: /\b(?:tap|click|press|swipe)\s+(?:on\s+)?(?:the\s+|a\s+|your\s+)?(?:[\w-]+\s+){0,2}(?:button|icon|tab|chip|link|arrow|ring|circle|hotspot|marker)s?\b/i, why: 'tells the student to use a control' },
    { re: /\bWriting Task\b/i, why: 'names the Writing Task button' },
    { re: /\bMark shared\b/i, why: 'names the share button' },
    { re: /\bDecision Point\b/i, why: 'names the scene viewer\'s decision step' },
    { re: /\bStory Timeline\b/i, why: 'names the Story Timeline panel' },
    { re: /\b(?:QR code|scan the code)\b/i, why: 'names the QR code' },
    { re: /\bthe app\b/i, why: 'talks about the app' },
    { re: /Προβολή AR|προβολή AR/, why: 'names the AR view (interface wording)' },
    { re: /κουμπί|πάτησε|πατήστε|Πάτησε|Πατήστε/, why: 'tells the student to use a control' },
    { re: /Εργασία γραφής|Εργασία Γραφής/, why: 'names the Writing Task button' },
    { re: /Σημείο Απόφασης|σημείο απόφασης/, why: 'names the scene viewer\'s decision step' },
];

/** Latin words a Greek text may carry: units and symbols. */
const LATIN_OK = new Set(['kw', 'kwh', 'w', 'bar', 'psi', 'kg', 'g', 'km', 'm', 'cm', 'mm', 'l', 'ml',
    'h', 'min', 's', 'rpm', 'hz', 'v', 'a', 'db', 'btu', 'pm', 'am', 'eur', 'co2', 'x']);

// ── Text helpers ───────────────────────────────────────────────────────────

const WORDLIKE = /[\p{L}\p{N}]/u;
/** The words of a text: whitespace tokens holding a letter or a digit. */
export function words(text) {
    return (String(text == null ? '' : text).match(/\S+/g) || []).filter((t) => WORDLIKE.test(t));
}
export const wordCount = (text) => words(text).length;
/** tools/count.mjs's own count (every whitespace token), for the cross-check. */
export const tokenCount = (text) => (String(text == null ? '' : text).trim().match(/\S+/g) || []).length;

/** Abbreviations that never end a sentence: titles before a name, "e.g." inside one. */
const ABBREV_NEVER = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'no', 'nr', 'vs', 'approx', 'e.g', 'i.e',
    'π.χ', 'οδ', 'αρ', 'τηλ', 'κα', 'δρ']);
/**
 * Abbreviations that end a sentence only when the next word starts with a
 * capital (or the line ends): "7:12 μ.μ. και έφυγε" is one sentence,
 * "7:12 μ.μ. Είσαι μόνος" is two; the same for a.m./p.m., AM/PM and etc.
 */
const ABBREV_CAPITAL = new Set(['a.m', 'p.m', 'am', 'pm', 'μ.μ', 'π.μ', 'μμ', 'πμ', 'etc', 'κ.λπ', 'κλπ', 'κ.ά']);
const CLOSERS = /["'”’»)\]]+$/u;

/** Word counts of the sentences of a text (each line is a unit of its own). */
export function sentenceLengths(text, lang) {
    const out = [];
    const ends = lang === 'el' ? /[.!?…;;]$/u : /[.!?…]$/u;
    for (const line of String(text == null ? '' : text).split('\n')) {
        let n = 0;
        const toks = line.split(/\s+/).filter(Boolean);
        toks.forEach((tok, i) => {
            if (WORDLIKE.test(tok)) n++;
            const bare = tok.replace(CLOSERS, '');
            if (!ends.test(bare)) return;
            const mark = bare.slice(-1);
            const stem = bare.replace(/[.!?…;;]+$/u, '').toLowerCase();
            if (mark === '.' && (ABBREV_NEVER.has(stem) || /^\p{L}$/u.test(stem))) return;
            if (mark === '.' && ABBREV_CAPITAL.has(stem)) {
                const next = toks[i + 1];
                const first = next ? next.replace(/^["'“‘«(\[]+/u, '').charAt(0) : '';
                if (next && !(first && first !== first.toLowerCase())) return;
            }
            if (n) out.push(n);
            n = 0;
        });
        if (n) out.push(n);
    }
    return out;
}

/** Digit groups with their separators removed ("€3,000" -> "3000"). */
export function numberTokens(text) {
    return (String(text == null ? '' : text).match(/\d+(?:[.,:]\d+)*/g) || []).map((t) => t.replace(/[.,:]/g, ''));
}

function multisetDiff(a, b) {
    const count = new Map();
    a.forEach((x) => count.set(x, (count.get(x) || 0) + 1));
    b.forEach((x) => count.set(x, (count.get(x) || 0) - 1));
    const onlyA = [], onlyB = [];
    for (const [k, v] of count) {
        for (let i = 0; i < v; i++) onlyA.push(k);
        for (let i = 0; i < -v; i++) onlyB.push(k);
    }
    return { onlyA, onlyB };
}

function textOf(value, lang) {
    if (value && typeof value === 'object') return typeof value[lang] === 'string' ? value[lang] : '';
    if (typeof value === 'string') return lang === 'en' ? value : '';
    return '';
}

// ── Loading ────────────────────────────────────────────────────────────────

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO = resolve(HERE, '..');

/** Everything the checks read from the app, loaded once. */
export function loadLintContext(repo = DEFAULT_REPO) {
    const paths = repoPaths(repo);
    const answers = loadAnswerModules(paths);
    return {
        paths,
        roleMarker: loadRoleMarker(paths),
        match: answers.match,
        answerKey: answers.key,
        normalize: loadNormalizer(paths),
        extractor: loadTermExtractor(paths),
        kit: loadKitText(paths),
        copyRules: loadCopyRules(paths),
        greek: loadGreekPlural(paths),
        scenes: loadSceneConfigs(paths),
        teamWorded: loadTeamWorded(paths),
        hasTerm: loadGraderHasTerm(paths),
        briefModel: loadBriefModel(paths),
    };
}

/** The Week 0 training scenario (week0-ministry-01): its pieces carry the pinned frame. */
export const isWeek0 = (scenario) => !!scenario && (scenario.week === 0 || /^week0-/.test(String(scenario.id || '')));

/** A scenarios-data.js text from a file path or a git ref of `repo`. */
export function readDataText(repo, pathOrRef) {
    if (pathOrRef && existsSync(pathOrRef)) return { text: readFileSync(pathOrRef, 'utf8'), label: resolve(pathOrRef) };
    const ref = pathOrRef || 'HEAD';
    const text = execFileSync('git', ['show', ref + ':ar-app/scenarios-data.js'],
        { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    let label = ref;
    try {
        label = ref + ' (' + execFileSync('git', ['rev-parse', '--short', ref], { cwd: repo, encoding: 'utf8' }).trim() + ')';
    } catch (e) { /* the ref resolved for git show; the label stays the ref */ }
    return { text, label };
}

// ── The station model ──────────────────────────────────────────────────────

/**
 * Every station of the data, one entry per (scenario, location). A scenario
 * listed in two sectors (week0-ministry-01) is taken once, from its first
 * sector; `copies` lists every sector that carries it.
 */
export function stationsOf(data) {
    const out = [];
    const seen = new Map();
    for (const sector of Object.keys(data)) {
        for (const sc of (data[sector] && data[sector].scenarios) || []) {
            if (!sc || !sc.id) continue;
            if (seen.has(sc.id)) { seen.get(sc.id).push(sector); continue; }
            const copies = [sector];
            seen.set(sc.id, copies);
            (sc.locations || []).forEach((loc, li) => out.push(stationEntry(sc, sector, li, loc, copies)));
        }
    }
    return out;
}

function stationEntry(sc, sector, li, loc, copies) {
    const id = sc.id;
    const at = (p) => `${id}#${li}:${p}`;
    const content = loc.content || {};
    const persp = content.narrativePerspectives || {};
    const legacyJobs = !(content.roleInstructions) && !!loc.roleSpecificInstructions;
    const jobs = content.roleInstructions || loc.roleSpecificInstructions || {};
    const clues = content.roleExclusiveInfo || loc.roleExclusiveInfo || {};
    const roles = {};
    for (const r of ROLES) {
        const p = persp[r] || {};
        roles[r] = {
            timeframe: { address: at(`content.narrativePerspectives.${r}.timeframe`), value: p.timeframe },
            witness: { address: at(`content.narrativePerspectives.${r}.witness`), value: p.witness },
            scene: { address: at(`content.narrativePerspectives.${r}.scene`), value: p.scene },
            clue: { address: at(`content.roleExclusiveInfo.${r}`), value: clues[r] },
            keyDetail: { address: at(`content.narrativePerspectives.${r}.keyDetail`), value: p.keyDetail },
            job: { address: legacyJobs ? at(`roleSpecificInstructions.${r}`) : at(`content.roleInstructions.${r}`), value: jobs[r] },
        };
    }
    return {
        key: `${id}#${li}`,
        scenarioId: id, sector, copies, li, locId: loc.id,
        name: textOf(loc.name, 'en') || loc.id,
        scenario: sc, loc,
        station: { address: at('content.scenario'), value: content.scenario },
        introduction: { address: at('content.introduction'), value: content.introduction },
        description: { address: `${id}:description`, value: sc.description },
        roles,
    };
}

// ── Allowed addresses (candidate mode) ─────────────────────────────────────

const ROLE_RE = '(navigator|narrator|recorder|critic)';
/** Where a candidate may differ from the base (the hand-off spec; decision options). */
export const ALLOWED = [
    { re: /^[^#:]+:description$/, what: 'scenario description' },
    { re: /^[^#:]+#\d+:content\.scenario$/, what: 'station line' },
    { re: /^[^#:]+#\d+:content\.introduction$/, what: 'introduction' },
    { re: /^[^#:]+#\d+:keyInformation$/, what: 'keyInformation (delete only)', deleteOnly: true },
    { re: new RegExp('^[^#:]+#\\d+:content\\.roleExclusiveInfo\\.' + ROLE_RE + '$'), what: 'clue' },
    { re: new RegExp('^[^#:]+#\\d+:content\\.roleInstructions\\.' + ROLE_RE + '$'), what: 'job' },
    { re: new RegExp('^[^#:]+#\\d+:roleSpecificInstructions\\.' + ROLE_RE + '$'), what: 'job (legacy key)' },
    { re: new RegExp('^[^#:]+#\\d+:content\\.narrativePerspectives\\.' + ROLE_RE + '\\.(timeframe|witness|scene|keyDetail)$'), what: 'perspective field' },
    { re: /^[^#:]+:decisionPoints\[\d+\]\.options\[\d+\]\.text$/, what: 'decision option' },
    // The scene's Characters panel (scene-viewer.html). Alignment only: a
    // change removes a contradiction with the fixed points, is listed in the
    // scenario's conflicts.md, and has no word budget.
    { re: /^[^#:]+:characters\[\d+\]\.(keyInfo|description)$/, what: 'character note (alignment only)', alignment: true },
];

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Leaf-level differences between two values: [{ path: [...], kind }]. */
function diff(a, b, path, out) {
    if (JSON.stringify(a) === JSON.stringify(b)) return out;
    if (isPlainObject(a) && isPlainObject(b)) {
        const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
        for (const k of keys) {
            if (!(k in b)) out.push({ path: [...path, k], kind: 'removed' });
            else if (!(k in a)) out.push({ path: [...path, k], kind: 'added' });
            else diff(a[k], b[k], [...path, k], out);
        }
        return out;
    }
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
        a.forEach((x, i) => diff(x, b[i], [...path, i], out));
        return out;
    }
    out.push({ path, kind: 'changed' });
    return out;
}

/**
 * Turn a data path into an address in the dossiers' and apply-patches.mjs's
 * form: `<id>[#<n>]:<dot.path>`, array indices as [n].
 */
function addressOf(sector, scenarioId, rest) {
    let head = `${scenarioId}:`;
    let steps = rest;
    if (rest[0] === 'locations' && typeof rest[1] === 'number') {
        head = `${scenarioId}#${rest[1]}:`;
        steps = rest.slice(2);
    }
    let out = '';
    for (const s of steps) out += typeof s === 'number' ? `[${s}]` : (out ? '.' : '') + s;
    return head + out;
}

/** The longest allowed address that `address` starts with, if any; `rest` is what follows it. */
function allowedPrefix(address) {
    const cuts = [address.length];
    for (let i = address.length - 1; i > 0; i--) if (address[i] === '.' || address[i] === '[') cuts.push(i);
    for (const n of cuts) {
        const head = address.slice(0, n);
        const rule = ALLOWED.find((r) => r.re.test(head));
        if (rule) return { address: head, rule, rest: address.slice(n) };
    }
    return null;
}

/**
 * Compare a candidate with its base. Returns the changed allowed addresses
 * per station key, and an issue for every other difference.
 */
export function compareData(base, cand) {
    const issues = [];
    const changed = new Map();   // station key -> Set of addresses
    const touched = new Set();   // scenario ids with an allowed change
    const sectors = new Set([...Object.keys(base), ...Object.keys(cand)]);
    for (const sector of sectors) {
        const a = base[sector], b = cand[sector];
        if (!a || !b) { issues.push(issue('E', 'address', sector, null, `sector ${sector} ${a ? 'removed' : 'added'}`)); continue; }
        const { scenarios: sa, ...restA } = a;
        const { scenarios: sb, ...restB } = b;
        for (const d of diff(restA, restB, [sector], [])) {
            issues.push(issue('E', 'address', d.path.join('.'), null, 'sector data changed (' + d.kind + ')'));
        }
        const byId = (list) => new Map((list || []).map((s, i) => [s && s.id, { s, i }]));
        const ma = byId(sa), mb = byId(sb);
        for (const id of new Set([...ma.keys(), ...mb.keys()])) {
            if (!ma.has(id) || !mb.has(id)) {
                issues.push(issue('E', 'address', `${id}`, null, `scenario ${ma.has(id) ? 'removed from' : 'added to'} ${sector}`));
                continue;
            }
            if (ma.get(id).i !== mb.get(id).i) issues.push(issue('E', 'address', `${id}`, null, `scenario moved within ${sector}`));
            for (const d of diff(ma.get(id).s, mb.get(id).s, [], [])) {
                const address = addressOf(sector, id, d.path);
                const hit = allowedPrefix(address);
                if (!hit) {
                    issues.push(issue('E', 'address', address, null, `change outside the allowed addresses (${d.kind}) in ${sector}`));
                    continue;
                }
                if (hit.rule.deleteOnly && !(hit.rest === '' && d.kind === 'removed')) {
                    issues.push(issue('E', 'shape', address, null, 'keyInformation may only be deleted'));
                    continue;
                }
                const m = /^([^#:]+)(?:#(\d+))?:/.exec(hit.address);
                touched.add(m[1]);
                const key = m[2] !== undefined ? `${m[1]}#${m[2]}` : `${m[1]}:`;
                if (!changed.has(key)) changed.set(key, new Set());
                changed.get(key).add(hit.address);
            }
        }
    }
    // Every allowed value that changed must be exactly { en, el } strings
    // (keyInformation excepted: it is deleted).
    for (const [, addrs] of changed) {
        for (const address of addrs) {
            if (/:keyInformation$/.test(address)) continue;
            const v = valueAt(cand, address);
            const ok = isPlainObject(v) && Object.keys(v).sort().join(',') === 'el,en'
                && typeof v.en === 'string' && typeof v.el === 'string';
            if (!ok) issues.push(issue('E', 'shape', address, null, 'value must be exactly { "en": "…", "el": "…" }'));
        }
    }
    // A scenario carried by two sectors stays identical in both.
    const copies = new Map();
    for (const sector of Object.keys(cand)) {
        for (const s of (cand[sector] && cand[sector].scenarios) || []) {
            if (!copies.has(s.id)) copies.set(s.id, []);
            copies.get(s.id).push({ sector, s });
        }
    }
    for (const [id, list] of copies) {
        if (list.length < 2) continue;
        const first = JSON.stringify(list[0].s);
        for (const c of list.slice(1)) {
            if (JSON.stringify(c.s) !== first) issues.push(issue('E', 'shape', id, null, `the copies in ${list[0].sector} and ${c.sector} differ`));
        }
    }
    return { issues, changed, touched };
}

/** The value at an address in data (first sector that has the scenario). */
export function valueAt(data, address) {
    const m = /^([^#:]+)(?:#(\d+))?:(.*)$/.exec(address);
    if (!m) return undefined;
    for (const sector of Object.keys(data)) {
        const sc = ((data[sector] && data[sector].scenarios) || []).find((s) => s && s.id === m[1]);
        if (!sc) continue;
        let v = m[2] !== undefined ? (sc.locations || [])[Number(m[2])] : sc;
        for (const k of m[3].match(/[^.[\]]+|\[\d+\]/g) || []) {
            const key = k[0] === '[' ? Number(k.slice(1, -1)) : k;
            v = v == null ? undefined : v[key];
        }
        return v;
    }
    return undefined;
}

function issue(sev, code, address, lang, msg, extra = {}) {
    return { sev, code, address, lang: lang || null, msg, ...extra };
}

// ── Per-text checks ────────────────────────────────────────────────────────

/** The role a role marker names, from its words ("NAVIGATOR ONLY:" -> navigator). */
function markerRole(marker, lang) {
    const w = marker.replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
    for (const r of ROLES) if (MARKER_WORDS[lang][r] === w) return r;
    return null;
}

/**
 * Analyse one field in one language: word count, sentences, and the issues
 * of its own text. `shown` is the text as the student reads it (a clue
 * without its marker). `f.pinned`: the field is a Week 0 piece, whose frame
 * the copy rules and the Greek plural check do not read (see the header).
 */
export function analyseField(ctx, f) {
    const { field, role, lang, text, address } = f;
    const issues = [];
    let shown = text;
    let marker = null;
    if (field === 'clue' && text) {
        const rm = ctx.roleMarker;
        const stripped = rm.stripLeading(text);
        if (stripped === text) {
            issues.push(issue('E', 'marker', address, lang, `does not open with the role marker "${MARKER_WORDS[lang][role]}:"`, { role, field }));
        } else {
            marker = text.slice(0, text.length - stripped.length);
            const named = markerRole(marker, lang);
            if (named !== role) {
                issues.push(issue('E', 'marker', address, lang, `opens with ${named ? 'the ' + named + "'s" : 'an unrecognised'} marker "${marker.trim()}", not the ${role}'s`, { role, field }));
            } else {
                // The catalogue's form: the marker, one space, the first line on the same line.
                const want = MARKER_WORDS[lang][role] + ': ';
                if (!text.startsWith(want) || !/\S/.test(text.charAt(want.length))) {
                    issues.push(issue('E', 'marker', address, lang, `write the marker as "${want}" followed by the clue's first line on the same line`, { role, field }));
                }
            }
        }
        shown = stripped.trim();
        const again = (shown.match(new RegExp(rm.PATTERN, 'giu')) || []).length;
        if (again) issues.push(issue('E', 'marker', address, lang, `carries ${again} more role marker${again > 1 ? 's' : ''} after the first; the marker comes once, at the start`, { role, field }));
    }
    const n = wordCount(shown);
    const budget = budgetFor(field, lang);
    const sents = field === 'timeframe' ? [] : sentenceLengths(shown, lang);
    const maxSent = sents.length ? Math.max(...sents) : 0;
    if (text && n > budget) issues.push(issue('E', 'budget-field', address, lang, `${n} words, budget ${budget}`, { role, field }));
    sents.forEach((s, i) => {
        const limit = field === 'keyDetail' && i === 0 ? KEY_FIRST : SENTENCE.max;
        if (s > limit) issues.push(issue('E', 'sentence-long', address, lang, `a sentence of ${s} words (limit ${limit})`, { role, field }));
    });
    if (field === 'clue' && shown) {
        const lines = shown.split('\n').map((l) => l.trim()).filter(Boolean);
        let heading = null;
        let facts = lines;
        if (lines.length && /:$/.test(lines[0])) { heading = lines[0]; facts = lines.slice(1); }
        if (heading && wordCount(heading) > scaled(CLUE.heading, lang)) {
            issues.push(issue('E', 'clue-lines', address, lang, `heading line of ${wordCount(heading)} words (limit ${scaled(CLUE.heading, lang)})`, { role, field }));
        }
        if (!facts.length) issues.push(issue('E', 'clue-lines', address, lang, 'no fact line after the heading', { role, field }));
        if (facts.length > CLUE.lines) {
            issues.push(issue('E', 'clue-lines', address, lang, `${facts.length} fact lines (limit ${CLUE.lines}; lines are separated by \\n)`, { role, field }));
        }
        facts.forEach((l, i) => {
            const w = wordCount(l);
            if (w > scaled(CLUE.lineWords, lang)) issues.push(issue('E', 'clue-lines', address, lang, `line ${i + 1} has ${w} words (limit ${scaled(CLUE.lineWords, lang)})`, { role, field }));
        });
        // The two speaking frames: what the record
        // shows, and what it does not, each a line of its own.
        for (const frame of [FRAMES[lang].shows, FRAMES[lang].not]) {
            if (!facts.some((l) => l.startsWith(frame))) {
                issues.push(issue('E', 'frames', address, lang, `no line opens with the frame "${frame}…"`, { role, field }));
            }
        }
    }
    // A range written with a dash, digits touching it ("3–5"): _extractKeyTerms
    // cuts it in two. A spaced dash between numbers ("22:48 — 3 occurrences")
    // is a break in the sentence, not a range.
    if (/\d[–—]\d/.test(shown)) {
        issues.push(issue('E', 'range-dash', address, lang, `a range with a dash ("${/\d+[–—]\d+/.exec(shown)[0]}"): write it with a hyphen, as in 3-5`, { role, field }));
    }
    // A Week 0 piece is read without its pinned frame ("Your torn piece of …
    // reads:" … "Share this with your team.", EN and EL), as app.js
    // _teamWordedPiece words it for the team: those words are the plan's and
    // the code's, not the writer's. Everything else in the piece is checked.
    const ruled = (f.pinned && field === 'clue') ? ctx.teamWorded(shown) : shown;
    if (lang === 'en') {
        for (const rule of ctx.copyRules) {
            const m = ruled.match(rule.re);
            if (m) issues.push(issue('E', 'copy', address, lang, `[${rule.id}] "${m[0]}": ${rule.why}`, { role, field }));
        }
    }
    for (const c of SCREEN_CONTROLS) {
        const m = shown.match(c.re);
        if (m) issues.push(issue('E', 'screen-control', address, lang, `"${m[0]}": ${c.why}`, { role, field }));
    }
    if (lang === 'el' && shown) {
        const plural = ctx.greek.pluralWords(ruled);
        if (plural.length) issues.push(issue('W', 'greek-plural', address, lang, `second person plural: ${[...new Set(plural)].join(', ')} (write to one student, εσύ)`, { role, field }));
        const latin = [];
        for (const raw of shown.split(/\s+/)) {
            const tok = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
            if (!/[A-Za-z]/.test(tok) || /\d/.test(tok)) continue;
            const lat = tok.replace(/[^A-Za-z'’-]/g, '');
            if (/^[A-Z][A-Z'’-]*$/.test(lat) || /^[A-Z]/.test(lat)) continue;   // code, acronym or name
            if (LATIN_OK.has(lat.toLowerCase())) continue;
            latin.push(tok);
        }
        if (latin.length) issues.push(issue('W', 'greek-latin', address, lang, `English left in the Greek: ${[...new Set(latin)].join(', ')}`, { role, field }));
    }
    return { field, role, lang, address, text, shown, marker, words: n, budget, sentences: sents, maxSentence: maxSent, issues };
}

// ── Station checks ─────────────────────────────────────────────────────────

/** Words of a role's piece as js/brief-model.js gives it (who and scene said once). */
function shownWords(m) {
    return [m.when, m.who, m.scene, m.clueText, m.keyDetail, m.job].reduce((n, t) => n + wordCount(t), 0);
}

/** Words of the station's keyInformation lines in one language. */
function kiWords(st, lang) {
    const ki = st.loc.keyInformation;
    const list = Array.isArray(ki) ? ki : (ki ? [ki] : []);
    return list.reduce((n, k) => n + wordCount(textOf(k && k.content ? k.content : k, lang)), 0);
}

/**
 * The numbers in what a role tells, each once: digit groups, separators
 * removed, as numberTokens reads them. A code that opens with a letter
 * (R-410A, TES-5, B2) is a name, not a number.
 */
export function pieceNumbers(text) {
    const bare = String(text == null ? '' : text).replace(/(^|[^\p{L}\p{N}])\p{L}[\p{L}‐-]*\d[\p{L}\p{N}‐-]*/gu, '$1');
    return [...new Set(numberTokens(bare))];
}

/** Every decision option of a scenario, EN and EL: budget, sentences, numbers. */
export function lintOptions(ctx, sc, only) {
    const issues = [];
    (Array.isArray(sc.decisionPoints) ? sc.decisionPoints : []).forEach((dp, i) => {
        ((dp && dp.options) || []).forEach((o, j) => {
            const address = `${sc.id}:decisionPoints[${i}].options[${j}].text`;
            if (only && !only.has(address)) return;
            const got = {};
            for (const lang of LANGS) {
                const a = analyseField(ctx, { field: 'option', role: null, lang, text: textOf(o && o.text, lang), address });
                got[lang] = a;
                issues.push(...a.issues.map((x) => (x.code === 'budget-field' ? { ...x, code: 'option' } : x)));
            }
            const d = multisetDiff(numberTokens(got.en.shown), numberTokens(got.el.shown));
            if (d.onlyA.length || d.onlyB.length) {
                issues.push(issue('E', 'option', address, null, `EN and EL differ in numbers: only in EN [${d.onlyA.join(', ')}], only in EL [${d.onlyB.join(', ')}]`));
            }
        });
    });
    return issues;
}

/** Every text of a station that the rewrite may touch, as [address, lang, text]. */
function stationTexts(st, langs = LANGS) {
    const out = [];
    for (const lang of langs) {
        out.push([st.station.address, lang, textOf(st.station.value, lang)]);
        out.push([st.introduction.address, lang, textOf(st.introduction.value, lang)]);
        for (const r of ROLES) for (const f of ROLE_FIELDS) out.push([st.roles[r][f].address, lang, textOf(st.roles[r][f].value, lang)]);
    }
    return out;
}

/**
 * All checks of one station. `opts.base` (a station entry of the base)
 * turns on the comparisons with the base; `opts.facts` the fact ledger.
 */
export function lintStation(ctx, st, opts = {}) {
    const issues = [];
    const rows = [];
    const pages = {};
    const briefs = {};
    const fieldAt = {};
    const descChanged = !!opts.checkDescription;
    const pinned = isWeek0(st.scenario);
    for (const lang of LANGS) {
        const stationA = analyseField(ctx, { field: 'station', role: null, lang, text: textOf(st.station.value, lang), address: st.station.address });
        rows.push(stationA);
        issues.push(...stationA.issues);
        if (!stationA.text) issues.push(issue('E', 'missing', st.station.address, lang, 'the station line is empty'));
        const kitLine = ctx.kit.deAR(stationA.text);
        if (kitLine !== stationA.text) issues.push(issue('E', 'kit-deAR', st.station.address, lang, 'the printed kit rewrites the station line (deAR): it holds AR wording'));
        fieldAt[`station.${lang}`] = stationA;
        // The introduction (the scene's Info panel): every one in the
        // catalogue; in a candidate, the ones it rewrote.
        const introText = textOf(st.introduction.value, lang);
        if (opts.catalogue ? !!introText : !!opts.checkIntroduction) {
            const intro = analyseField(ctx, { field: 'introduction', role: null, lang, text: introText, address: st.introduction.address });
            rows.push(intro);
            issues.push(...intro.issues);
            fieldAt[`introduction.${lang}`] = intro;
        }
        if (descChanged) {
            const d = analyseField(ctx, { field: 'description', role: null, lang, text: textOf(st.description.value, lang), address: st.description.address });
            rows.push(d);
            issues.push(...d.issues);
        }
        for (const r of ROLES) {
            let total = stationA.words;
            const sents = [...stationA.sentences];
            for (const f of ROLE_FIELDS) {
                const ref = st.roles[r][f];
                const a = analyseField(ctx, { field: f, role: r, lang, text: textOf(ref.value, lang), address: ref.address, pinned });
                rows.push(a);
                issues.push(...a.issues);
                fieldAt[`${r}.${f}.${lang}`] = a;
                if (REQUIRED.has(f) && !a.text.trim()) issues.push(issue('E', 'missing', ref.address, lang, `the ${r}'s ${f} is missing or empty`, { role: r, field: f }));
                sents.push(...a.sentences);
            }
            // The page as the role card shows it: a witness or scene line
            // the clue already holds is printed once (js/brief-model.js).
            const m = ctx.briefModel.forRole(st.loc, r, lang);
            total += shownWords(m) + kiWords(st, lang);
            const mean = sents.length ? sents.reduce((x, y) => x + y, 0) / sents.length : 0;
            pages[`${r}.${lang}`] = { role: r, lang, words: total, cap: STUDENT_CAP[lang], meanSentence: mean, maxSentence: sents.length ? Math.max(...sents) : 0 };
            if (total > STUDENT_CAP[lang]) issues.push(issue('E', 'budget-student', `${st.key}:${r}`, lang, `the ${r}'s page is ${total} words (station line + six fields, as the card shows them), cap ${STUDENT_CAP[lang]}`, { role: r }));
            const told = pieceNumbers([m.who, m.scene, m.clueText, m.keyDetail].join('\n'));
            if (told.length > PIECE_NUMBERS) issues.push(issue('E', 'piece-numbers', `${st.key}:${r}`, lang, `the ${r} tells ${told.length} numbers (${told.join(', ')}), limit ${PIECE_NUMBERS}`, { role: r }));
            if (mean > SENTENCE.mean) issues.push(issue('E', 'sentence-mean', `${st.key}:${r}`, lang, `the ${r}'s page has a mean sentence of ${mean.toFixed(1)} words (limit ${SENTENCE.mean})`, { role: r }));
        }
        // The Symmetric brief: the station line and all four pieces and jobs,
        // every marker stripped, as the shared brief shows them.
        const sym = stationA.words + kiWords(st, lang)
            + ROLES.reduce((n, r) => n + shownWords(ctx.briefModel.forRole(st.loc, r, lang, { marker: 'all' })), 0);
        briefs[lang] = { lang, words: sym, cap: SYMMETRIC_CAP[lang] };
        if (sym > SYMMETRIC_CAP[lang]) issues.push(issue('E', 'budget-symmetric', `${st.key}:brief`, lang, `the Symmetric brief is ${sym} words (station line + four pieces and jobs), cap ${SYMMETRIC_CAP[lang]}`));
    }
    // The Key Information panel shows before the scene, beside these texts.
    if (kiWords(st, 'en') || kiWords(st, 'el')) {
        issues.push(issue('E', 'key-info', `${st.key}:keyInformation`, null, `the station keeps keyInformation, shown before the scene beside its texts: delete the field once any fact it holds is in the station line or a clue`));
    }
    // EN and EL carry the same numbers, field by field.
    const pairs = [['station', st.station.address, 'station'], ['introduction', st.introduction.address, 'introduction']];
    for (const r of ROLES) for (const f of ROLE_FIELDS) pairs.push([`${r}.${f}`, st.roles[r][f].address, f]);
    for (const [k, address, f] of pairs) {
        const en = fieldAt[`${k}.en`], el = fieldAt[`${k}.el`];
        if (!en || !el || !en.text || !el.text) continue;
        const d = multisetDiff(numberTokens(en.shown), numberTokens(el.shown));
        if (d.onlyA.length || d.onlyB.length) {
            issues.push(issue('E', 'numbers', address, null, `EN and EL differ in numbers: only in EN [${d.onlyA.join(', ')}], only in EL [${d.onlyB.join(', ')}]`, { field: f }));
        }
    }
    // A number of two or more digits (an anchor, rule 7) in two roles' clues (EN).
    const seenNum = new Map();
    for (const r of ROLES) {
        for (const n of new Set(numberTokens(fieldAt[`${r}.clue.en`].shown).filter((x) => x.length >= 2))) {
            if (!seenNum.has(n)) seenNum.set(n, []);
            seenNum.get(n).push(r);
        }
    }
    for (const [n, rs] of seenNum) {
        if (rs.length > 1) issues.push(issue('W', 'number-shared', `${st.key}:content.roleExclusiveInfo`, 'en', `the number ${n} is in the clues of ${rs.join(' and ')}`));
    }
    // The role's tasks as the AR card and the printed set list them.
    for (const r of ROLES) {
        for (const lang of LANGS) {
            const a = fieldAt[`${r}.job.${lang}`];
            if (!a.text) continue;
            // As the kit prints it (deAR first); AR wording itself is screen-control's.
            const job = ctx.kit.deAR(a.text).trim();
            const items = ctx.kit.taskItems(job);
            if (items.length === 1 && items[0] === job) continue;
            const numbered = items.length === 2 && /^1\.\s/.test(job) && /\s2\.\s/.test(job);
            if (numbered) issues.push(issue('W', 'kit-job', a.address, lang, 'the job is a numbered "1. … 2. …" list: the SPEC asks for one or two plain sentences', { role: r, field: 'job' }));
            else issues.push(issue('E', 'kit-job', a.address, lang, `the kit's task split (${ctx.kit.splitSource}) gives ${items.length} item${items.length === 1 ? '' : 's'}${items.length ? ': ' + items.map((x) => '"' + x + '"').join(' | ') : ''}, not the job as written`, { role: r, field: 'job' }));
        }
    }
    // The marker in the form the base uses.
    if (opts.base) {
        for (const r of ROLES) {
            for (const lang of LANGS) {
                const a = fieldAt[`${r}.clue.${lang}`];
                const baseText = textOf(opts.base.roles[r].clue.value, lang);
                const baseStripped = ctx.roleMarker.stripLeading(baseText);
                const baseMarker = baseText.slice(0, baseText.length - baseStripped.length);
                if (a.marker != null && baseMarker && a.marker !== baseMarker) {
                    issues.push(issue('E', 'marker', a.address, lang, `marker "${a.marker.trim()}" is not in the base's form "${baseMarker.trim()}"`, { role: r, field: 'clue' }));
                }
            }
        }
    }
    const terms = gradingTerms(ctx, st, opts.base ? opts.base : null);
    issues.push(...terms.issues);
    if (opts.facts) issues.push(...checkFacts(ctx, st, opts.facts));
    return { station: st, rows, pages, briefs, issues, terms };
}

// ── Grading terms ──────────────────────────────────────────────────────────

let lowercaseWordsCache = null;
/**
 * Every word the catalogue's prose (its { en, el } values) writes in lower
 * case: a capitalised term whose word also stands in lower case somewhere is
 * a common word capitalised by its place ("Tomorrow", "Valve"), not a name.
 */
function lowercaseWords(ctx, data) {
    if (lowercaseWordsCache && lowercaseWordsCache.data === data) return lowercaseWordsCache.set;
    const set = new Set();
    const add = (s) => {
        for (const w of String(s).match(/[\p{L}]+/gu) || []) {
            if (w[0] === w[0].toLowerCase() && w[0] !== w[0].toUpperCase()) set.add(ctx.match.normalizeAnswerText(w));
        }
    };
    const walk = (v) => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') {
            for (const [k, x] of Object.entries(v)) {
                if ((k === 'en' || k === 'el') && typeof x === 'string') add(x);
                else walk(x);
            }
        }
    };
    walk(data);
    lowercaseWordsCache = { data, set };
    return set;
}

/**
 * The words of the scenario's character names (characters[].name and
 * .nameEl, either a string or { en, el }), first names and surnames, three
 * letters or more, normalised.
 */
function characterNameWords(ctx, scenario) {
    const out = new Set();
    for (const c of (scenario && scenario.characters) || []) {
        for (const v of [c && c.name, c && c.nameEl]) {
            const names = typeof v === 'string' ? [v] : (v && typeof v === 'object' ? [v.en, v.el] : []);
            for (const n of names) {
                if (typeof n !== 'string') continue;
                for (const w of n.split(/[^\p{L}]+/u)) if (w.length >= 3) out.add(ctx.match.normalizeAnswerText(w));
            }
        }
    }
    return out;
}

/** A word that is a name word, allowing a Greek case ending («Μιχάλη» for «Μιχάλης»). */
function isNameWord(word, names) {
    if (names.has(word)) return true;
    if (word.length < 4) return false;
    for (const n of names) {
        if (n.length >= 4 && (word.startsWith(n) || n.startsWith(word)) && Math.abs(word.length - n.length) <= 2) return true;
    }
    return false;
}

/** A grading term that is a number: digit groups with separators, a ° or % after it allowed. */
const NUMBER_TERM = /^(\d+(?:[.,:]\d+)*)(?:\s*(?:°[CF]?|%))?$/;

/**
 * The value a number's spelling stands for, the same in EN and EL:
 * thousands ("12,408", «12.408») and decimals ("0.5", «0,5») by value; a
 * time or a date as written, a comma read as a point.
 */
export function numberKey(token) {
    const t = String(token);
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(t)) return 'n:' + Number(t.replace(/[.,]/g, ''));
    if (/^\d+(?:[.,]\d+)?$/.test(t)) return 'n:' + parseFloat(t.replace(',', '.'));
    return 'n:' + t.replace(/,/g, '.');
}

/**
 * The fact a grading term stands for, so that one number counts once. The
 * extractor cuts "12,408" into "12" and "408" (a comma ends its token) and
 * keeps «12.408» and "7:12" whole, so a number term is read as the whole
 * number it stands in, in the role's own clue: the places the extractor can
 * have mined it from (not inside a number written with a point or a colon),
 * joined across a comma between digits; a place where it stands alone wins.
 * Any other term is itself (normalised).
 */
export function anchorOf(ctx, term, clueText) {
    const m = NUMBER_TERM.exec(String(term));
    if (!m) return 't:' + ctx.match.normalizeAnswerText(term);
    const num = m[1];
    const text = String(clueText || '');
    const digit = (i) => /\d/.test(text[i] || '');
    let around = null;
    for (const hit of text.matchAll(new RegExp('(?<![\\d\\p{L}])' + num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!\\d)', 'gu'))) {
        let a = hit.index, b = hit.index + num.length;
        if (/[.:]/.test(text[a - 1] || '') && digit(a - 2)) continue;   // the tail of "7:12" or «12.408»
        if (/[.:]/.test(text[b] || '') && digit(b + 1)) continue;       // the head of one
        while (text[a - 1] === ',' && digit(a - 2)) { a -= 1; while (digit(a - 1)) a--; }
        while (text[b] === ',' && digit(b + 1)) { b += 1; while (digit(b)) b++; }
        const whole = text.slice(a, b);
        if (whole === num) { around = null; break; }
        if (around === null) around = whole;
    }
    return numberKey(around || num);
}

/**
 * The integration terms app.js mines from each role's clue (EN + EL), with
 * the terms unique to the role, the ones that look like noise, and the
 * facts (anchors) the unique ones stand for.
 *
 * Unique is tested the grader's way: a term of one role is not unique when
 * another role's clue (EN or EL, without its role marker) earns it by
 * js/cases-framework.js hasTerm, so "12" is not unique beside a clue that
 * holds "7:12". terms-unique counts the anchors of the unique terms that are
 * not weak: "12,408" (mined as "12" and the fragment "408") and «12.408» are
 * one number, and "000" of "€8,000" counts for nothing.
 */
export function gradingTerms(ctx, st, baseSt) {
    const issues = [];
    const req = ctx.extractor.extractRequiredInfoElements(st.loc);
    const norm = (t) => ctx.match.normalizeAnswerText(t);
    const perRole = {};
    for (const r of ROLES) perRole[r] = ((req[r] && req[r][0] && req[r][0].terms) || []).slice();
    const lower = lowercaseWords(ctx, ctx.catalogueForWords || st.scenario);
    const names = characterNameWords(ctx, st.scenario);
    const clueText = {}, quoted = {};
    for (const r of ROLES) {
        clueText[r] = textOf(st.roles[r].clue.value, 'en') + '\n' + textOf(st.roles[r].clue.value, 'el');
        quoted[r] = LANGS.map((lang) => ctx.roleMarker.stripAll(textOf(st.roles[r].clue.value, lang))).join('\n');
    }
    const out = {};
    for (const r of ROLES) {
        const own = perRole[r];
        const others = ROLES.filter((x) => x !== r);
        const otherTerms = new Set(others.flatMap((x) => perRole[x].map(norm)));
        const unique = own.filter((t) => !otherTerms.has(norm(t)) && !others.some((x) => ctx.hasTerm(t, quoted[x])));
        const junk = own.filter((t) => {
            if (/^\d+$/.test(t)) {
                // A thousands fragment: "000" of "€8,000".
                const re = new RegExp('(^|[^\\d.,])' + t + '(?![\\d])', 'u');
                return !re.test(clueText[r]);
            }
            return !/\s|\d/.test(t) && lower.has(norm(t));
        });
        const anchors = new Map();
        for (const t of unique) {
            if (junk.includes(t)) continue;
            const k = anchorOf(ctx, t, clueText[r]);
            if (!anchors.has(k)) anchors.set(k, []);
            anchors.get(k).push(t);
        }
        const counted = [...anchors.values()];
        const address = st.roles[r].clue.address;
        if (!own.length) issues.push(issue('E', 'terms-empty', address, null, `the ${r}'s clue yields no grading term`, { role: r }));
        else if (counted.length < 2) {
            issues.push(issue('E', 'terms-unique', address, null, `the ${r}'s clue yields ${counted.length} term${counted.length === 1 ? '' : 's'} no other role's clue earns (need 2; weak terms do not count, a number counts once in EN and EL): ${counted.map((g) => g.join(' = ')).join(', ') || 'none'} (all terms: ${own.join(', ')})`, { role: r }));
        }
        if (junk.length) issues.push(issue('W', 'terms-junk', address, null, `weak terms the grader will match: ${junk.join(', ')}`, { role: r }));
        // Every report names the characters, so a unique term that is a
        // character's name earns this role integration credit for free.
        const named = unique.filter((t) => String(t).split(/[^\p{L}]+/u).some((w) => w && isNameWord(norm(w), names)));
        if (named.length) {
            issues.push(issue('W', 'terms-name', address, null, `terms only the ${r} has that name a character (any report naming the character earns the credit): ${named.join(', ')}`, { role: r }));
        }
        out[r] = { terms: own, unique, junk, named, counted };
        if (baseSt) {
            const breq = ctx.extractor.extractRequiredInfoElements(baseSt.loc);
            const bterms = (breq[r] && breq[r][0] && breq[r][0].terms) || [];
            const bset = new Set(bterms.map(norm)), cset = new Set(own.map(norm));
            out[r].base = bterms;
            out[r].added = own.filter((t) => !bset.has(norm(t)));
            out[r].removed = bterms.filter((t) => !cset.has(norm(t)));
        }
    }
    return { roles: out, issues };
}

// ── Facts (facts.json) ─────────────────────────────────────────────────────

const HOME_RE = new RegExp('^(station|introduction|' + ROLE_RE + '\\.(' + ROLE_FIELDS.join('|') + '))$');

/** Read <dir>/<scenarioId>/facts.json, or null. */
export function readFacts(dir, scenarioId) {
    const f = join(dir, scenarioId, 'facts.json');
    if (!existsSync(f)) return null;
    return { file: f, json: JSON.parse(readFileSync(f, 'utf8')) };
}

export function checkFacts(ctx, st, factsDoc) {
    const issues = [];
    const json = factsDoc.json || {};
    const where = `${st.key} (${factsDoc.file || 'facts'})`;
    const stationFacts = json.stations && json.stations[st.locId];
    if (!stationFacts) {
        issues.push(issue('W', 'facts-shape', where, null, `facts.json has no entry for station ${st.locId}`));
        return issues;
    }
    const fieldText = (home, lang) => {
        if (home === 'station') return textOf(st.station.value, lang);
        if (home === 'introduction') return textOf(st.introduction.value, lang);
        const [r, f] = home.split('.');
        return textOf(st.roles[r][f].value, lang);
    };
    const found = (t, home, lang) => tokenFound(ctx, t, fieldText(home, lang));
    const allHomes = ['station', 'introduction', ...ROLES.flatMap((r) => ROLE_FIELDS.map((f) => `${r}.${f}`))];
    const seen = new Set();
    for (const fact of stationFacts.facts || []) {
        const id = fact && fact.id;
        const at = `${where} fact ${id || '?'}`;
        if (!id || seen.has(id)) issues.push(issue('E', 'facts-shape', at, null, id ? 'duplicate fact id' : 'a fact without an id'));
        seen.add(id);
        if (!['keep', 'scene-only', 'dropped'].includes(fact.status)) { issues.push(issue('E', 'facts-shape', at, null, `unknown status "${fact.status}"`)); continue; }
        const tokens = fact.tokens || {};
        if (fact.status === 'keep') {
            if (!HOME_RE.test(fact.home || '')) { issues.push(issue('E', 'facts-shape', at, null, `keep fact with home "${fact.home}" (station, introduction or <role>.<field>)`)); continue; }
            for (const lang of LANGS) {
                const list = Array.isArray(tokens[lang]) ? tokens[lang] : [];
                if (!list.length) { issues.push(issue('W', 'facts-shape', at, lang, 'keep fact with no tokens to check')); continue; }
                for (const t of list) {
                    if (!found(t, fact.home, lang)) issues.push(issue('E', 'facts-keep', at, lang, `token "${t}" is not in its home field ${fact.home}`));
                }
                // Not elsewhere on the same student's page.
                let others = [];
                if (fact.home === 'station') others = ROLES.flatMap((r) => ROLE_FIELDS.map((f) => `${r}.${f}`));
                else if (fact.home !== 'introduction') {
                    const [r] = fact.home.split('.');
                    others = ['station', ...ROLE_FIELDS.map((f) => `${r}.${f}`)].filter((h) => h !== fact.home);
                }
                for (const h of others) {
                    for (const t of list) {
                        if (found(t, h, lang)) issues.push(issue('E', 'facts-keep', at, lang, `token "${t}" is also in ${h}, which the same student reads`));
                    }
                }
            }
        } else {
            for (const lang of LANGS) {
                const list = Array.isArray(tokens[lang]) ? tokens[lang] : [];
                for (const h of allHomes) {
                    for (const t of list) {
                        if (found(t, h, lang)) issues.push(issue('E', 'facts-gone', at, lang, `${fact.status} token "${t}" is still in ${h}`));
                    }
                }
            }
        }
    }
    return issues;
}

/**
 * Does a fact token stand in a text? Case- and accent-insensitive (the
 * answer matcher's normalisation) and on word boundaries, so «Σάββατο» does
 * not match «Σαββατοκύριακο»; a token ending in * matches a word start
 * («Σαββάτ*» matches «Σαββάτου»). A number keeps its digits whole ("5 bar"
 * does not match "0.5 bar" or "15 bar"), and a number with a unit matches
 * with or without the space between them ("45 km", "45km").
 */
export function tokenFound(ctx, token, text) {
    let t = ctx.match.normalizeAnswerText(token);
    const stem = t.endsWith('*');
    if (stem) t = t.slice(0, -1).trim();
    if (!t || !text) return false;
    let body = '';
    for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (c === ' ') {
            body += (/\d/.test(t[i - 1] || '') && /[\p{L}°%€$£]/u.test(t[i + 1] || '')) ? '\\s*' : '\\s+';
            continue;
        }
        body += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    let pre = '';
    if (/^[\p{L}\p{N}]/u.test(t)) pre = '(?<![\\p{L}\\p{N}])' + (/^\d/.test(t) ? '(?<!\\d[.,:])' : '');
    let post = '';
    if (!stem && /[\p{L}\p{N}]$/u.test(t)) post = '(?![\\p{L}\\p{N}])' + (/\d$/.test(t) ? '(?![.,:]\\d)' : '');
    return new RegExp(pre + body + post, 'u').test(ctx.match.normalizeAnswerText(text));
}

/**
 * A rewritten character note (the scene's Characters panel, scene-viewer.html):
 * alignment only, so no word budget, but the copy rules on the English, the
 * same numbers in EN and EL, no empty language, and the scenario's
 * conflicts.md (beside its facts.json) must name the address (a warning).
 */
export function checkCharacterNote(ctx, data, note, factsDir) {
    const issues = [];
    const v = valueAt(data, note.address);
    const en = textOf(v, 'en');
    const el = textOf(v, 'el');
    for (const lang of LANGS) {
        if (!textOf(v, lang).trim()) issues.push(issue('E', 'missing', note.address, lang, 'the character note is empty'));
    }
    for (const rule of ctx.copyRules) {
        const m = en.match(rule.re);
        if (m) issues.push(issue('E', 'copy', note.address, 'en', `[${rule.id}] "${m[0]}": ${rule.why}`));
    }
    const d = multisetDiff(numberTokens(en), numberTokens(el));
    if (d.onlyA.length || d.onlyB.length) {
        issues.push(issue('E', 'numbers', note.address, null, `EN and EL differ in numbers: only in EN [${d.onlyA.join(', ')}], only in EL [${d.onlyB.join(', ')}]`));
    }
    if (!factsDir) {
        issues.push(issue('W', 'conflicts', note.address, null, 'a character note changed: run with --facts <patches folder> to check that its conflicts.md lists it'));
    } else {
        const f = join(factsDir, note.id, 'conflicts.md');
        if (!existsSync(f)) issues.push(issue('W', 'conflicts', note.address, null, `a character note changed and ${f} does not exist`));
        else if (!readFileSync(f, 'utf8').includes(note.address)) issues.push(issue('W', 'conflicts', note.address, null, `a character note changed but ${f} does not name ${note.address}`));
    }
    return issues;
}

// ── Answerability ──────────────────────────────────────────────────────────

/** The numbers of a text as values ("€3,000" -> 3000, "0,5" -> 0.5, "+5°C" -> 5). */
function numbersIn(text) {
    const out = [];
    for (const m of String(text).matchAll(/(^|[^\p{L}\p{N}.,])([-−]?)(\d+(?:[.,]\d+)*)/gu)) {
        let t = m[3];
        if (/^\d{1,3}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, '');
        else t = t.replace(',', '.');
        const v = parseFloat(t);
        if (!isNaN(v)) out.push({ value: m[2] ? -v : v, index: m.index + m[1].length + m[2].length, raw: m[3] });
    }
    return out;
}

function unitRequired(unit) {
    return !!unit && (unit.length <= 3 || /^°/.test(unit) || unit === '%');
}

/** A currency unit: English writes it before the number ("€46"), Greek after it ("46 €"). */
const CURRENCY = /^(?:€|\$|£|EUR|USD|GBP)$/i;

/** Can `spec` be found in `text`? Returns the matching snippet or null. */
export function findAnswer(ctx, spec, text) {
    if (!text) return null;
    const v = ctx.match.normalizeAnswerText(text);
    if (spec.accept) {
        // The words of the story, not the everyday wordings (`also`) that the check takes too.
        for (const alt of ctx.match.acceptAlternatives({ accept: { ...spec.accept, also: [] } })) {
            const a = ctx.match.normalizeAnswerText(alt);
            if (a && ctx.match.alternativeMatches(a, v)) return alt;
        }
        return null;
    }
    const nums = numbersIn(text);
    // The unit after the number ("22 bar", "6°C", "46 €"), one space allowed;
    // a currency on either side ("€46", "€ 46").
    const unitOk = (n) => {
        if (!unitRequired(spec.unit)) return true;
        const unit = spec.unit.toLowerCase();
        const after = text.slice(n.index + n.raw.length, n.index + n.raw.length + spec.unit.length + 2).replace(/^\s/, '');
        if (after.toLowerCase().startsWith(unit)) return true;
        if (!CURRENCY.test(spec.unit)) return false;
        const before = text.slice(Math.max(0, n.index - spec.unit.length - 1), n.index).replace(/\s$/, '');
        return before.toLowerCase().endsWith(unit);
    };
    if (spec.num) {
        const tol = typeof spec.num.tol === 'number' ? spec.num.tol : 0;
        const hit = nums.find((n) => Math.abs(n.value - spec.num.value) <= tol && unitOk(n));
        return hit ? hit.raw + (spec.unit ? ' ' + spec.unit : '') : null;
    }
    if (spec.range) {
        const lo = nums.find((n) => n.value === spec.range.min);
        const hi = nums.find((n) => n.value === spec.range.max);
        return lo && hi ? `${lo.raw}-${hi.raw}` : null;
    }
    return null;
}

function bilingualStrings(v, out = []) {
    if (Array.isArray(v)) v.forEach((x) => bilingualStrings(x, out));
    else if (v && typeof v === 'object') {
        if (typeof v.en === 'string' || typeof v.el === 'string') {
            if (typeof v.en === 'string') out.push(v.en);
            if (typeof v.el === 'string') out.push(v.el);
        }
        for (const [k, x] of Object.entries(v)) {
            if (k === 'en' || k === 'el') continue;
            if (k === 'chip' && typeof x === 'string') out.push(x.replace(/<[^>]+>/g, ' '));
            else bilingualStrings(x, out);
        }
    }
    return out;
}

/** The fixed sources of a station: what the rewrite never changes. */
function fixedSources(ctx, st) {
    const loc = st.loc;
    const content = loc.content || {};
    const out = [];
    for (const h of content.hotspots || []) {
        for (const k of ['label', 'observationPrompt', 'expectedDiagnosis']) {
            for (const lang of LANGS) out.push(['hotspots', textOf(h[k], lang)]);
        }
    }
    const scene = ctx.scenes[st.key];
    if (scene) bilingualStrings({ visuals: scene.visuals, lively: scene.lively, depth: scene.depth }).forEach((t) => out.push(['scene', t]));
    const art = [loc.sceneImage, scene && scene.targetImg].filter(Boolean);
    for (const rel of art) svgText(join(ctx.paths.arApp, rel)).forEach((t) => out.push(['art', t]));
    for (const v of content.vocabulary || loc.vocabulary || []) {
        out.push(['vocabulary', typeof v.term === 'string' ? v.term : textOf(v.term, 'en')]);
        for (const lang of LANGS) out.push(['vocabulary', textOf(v.definition, lang)]);
    }
    const dps = Array.isArray(st.scenario.decisionPoints) ? st.scenario.decisionPoints : [];
    for (const dp of dps) {
        const dpLoc = dp.location || dp.locationId;
        if (dpLoc && dpLoc !== loc.id && String(dpLoc) !== String(st.li + 1)) continue;
        bilingualStrings(dp).forEach((t) => out.push(['decisions', t]));
    }
    return out.filter(([, t]) => t);
}

/** The station's texts the rewrite may change, with their addresses. */
function textSources(st) {
    const out = [];
    for (const [address, lang, t] of stationTexts(st)) if (t) out.push([address, lang, t]);
    for (const lang of LANGS) {
        const d = textOf(st.description.value, lang);
        if (d) out.push([st.description.address, lang, d]);
        (st.loc.keyInformation || []).forEach((k, i) => {
            const t = textOf(k, lang);
            if (t) out.push([`${st.key}:keyInformation[${i}]`, lang, t]);
        });
    }
    return out;
}

/** Where each authored answer of a station can be found. */
export function stationAnswerability(ctx, st, withFixed = true) {
    const out = {};
    const scaffolding = (st.loc.writingTask && (st.loc.writingTask.scaffolding || {
        low: st.loc.writingTask.lowScaffolding, high: st.loc.writingTask.highScaffolding })) || {};
    const fixed = withFixed ? fixedSources(ctx, st) : [];
    const texts = textSources(st);
    for (const level of Object.keys(scaffolding)) {
        const sc = scaffolding[level];
        if (!sc || !Array.isArray(sc.answers)) continue;
        const labels = sc.template ? ctx.answerKey.blankLabels(sc.template) : [];
        sc.answers.forEach((spec, i) => {
            if (spec == null) return;
            const id = `${st.key}:${level}[${i}]`;
            const fixedHits = {};
            for (const [src, t] of fixed) {
                if (fixedHits[src]) continue;
                const hit = findAnswer(ctx, spec, t);
                if (hit) fixedHits[src] = hit;
            }
            const textHits = {};
            for (const [address, , t] of texts) {
                if (textHits[address]) continue;
                const hit = findAnswer(ctx, spec, t);
                if (hit) textHits[address] = hit;
            }
            out[id] = {
                label: labels[i] || '',
                kind: spec.accept ? 'accept' : spec.num ? 'num' : spec.range ? 'range' : 'other',
                expected: ctx.answerKey.expectedText(spec, 'en'),
                fixed: Object.keys(fixedHits),
                texts: Object.keys(textHits),
                found: { ...fixedHits, ...textHits },
            };
        });
    }
    return out;
}

/** The answerability record of a whole data set (the baseline file's body). */
export function answerabilityOf(ctx, data, label) {
    const answers = {};
    for (const st of stationsOf(data)) Object.assign(answers, stationAnswerability(ctx, st));
    const vals = Object.values(answers);
    return {
        base: label,
        rule: 'An answer is findable in a text when one of its accept alternatives matches it the way '
            + 'js/answer-match.js matches a student\'s blank (alternativeMatches), when a number within its '
            + 'tolerance stands in it (followed by the unit when the unit is a symbol or up to three letters; '
            + 'a currency may also stand before it, as in "€46"), '
            + 'or, for a range, when both ends stand in it. fixed: hotspots, scene (config), art (scene SVG text), '
            + 'vocabulary, decisions; texts: the station\'s pre-scene fields by address.',
        summary: {
            answers: vals.length,
            findable: vals.filter((a) => a.fixed.length || a.texts.length).length,
            fixed: vals.filter((a) => a.fixed.length).length,
            textsOnly: vals.filter((a) => !a.fixed.length && a.texts.length).length,
            nowhere: vals.filter((a) => !a.fixed.length && !a.texts.length).length,
        },
        answers,
    };
}

/**
 * Answers the base could find only in the station's texts that the
 * candidate's texts no longer hold. (Fixed sources never change, so an
 * answer the scene or the hotspots hold stays findable.)
 */
export function answerabilityRegressions(ctx, st, baseRecord) {
    const issues = [];
    const now = stationAnswerability(ctx, st, false);
    for (const [id, was] of Object.entries(baseRecord)) {
        if (!id.startsWith(st.key + ':')) continue;
        if (was.fixed.length || !was.texts.length) continue;
        const cur = now[id];
        if (!cur) { issues.push(issue('W', 'answerability', id, null, 'answer not in the candidate any more')); continue; }
        if (!cur.texts.length) {
            issues.push(issue('E', 'answerability', id, null, `answer "${was.expected}" (${was.label || 'blank'}) was findable only in ${was.texts.join(', ')} and is now findable nowhere`));
        }
    }
    return issues;
}

// ── count.mjs's averages (the cross-check) ─────────────────────────────────

/** The averages tools/count.mjs prints, computed the way it computes them. */
export function countAverages(ctx, data, lang) {
    const D = JSON.parse(JSON.stringify(data));
    for (const sector of Object.keys(D)) for (const s of D[sector].scenarios || []) ctx.normalize(s);
    const t = (v) => (v == null ? '' : (typeof v === 'string' ? v : (v[lang] ?? v.en ?? '')));
    const wc = tokenCount;
    let own = 0, mates = 0, n = 0;
    const totals = [];
    for (const sector of Object.keys(D)) for (const s of D[sector].scenarios || []) {
        if (sector === 'tourism' && s.id.startsWith('week0')) continue;
        (s.locations || []).forEach((loc) => {
            const c = loc.content || {};
            const shared = wc(t(c.scenario)) + (loc.keyInformation || []).reduce((a, k) => a + wc(t(k)), 0)
                + (c.vocabulary || []).reduce((a, v) => a + wc(v.term) + wc(t(v.definition)), 0);
            for (const r of ROLES) {
                const p = (c.narrativePerspectives || {})[r] || {};
                const o = wc(t((c.roleInstructions || {})[r])) + wc(t((c.roleExclusiveInfo || {})[r])) + wc(t(p.timeframe))
                    + wc(t(p.witness)) + wc(p.emotionalTone || '') + ((p.arVisuals && p.arVisuals.overlays) || []).length * 2
                    + wc(t(p.scene)) + wc(t(p.keyDetail));
                const m = ROLES.filter((x) => x !== r).reduce((a, x) => a + wc(t((c.roleExclusiveInfo || {})[x])), 0);
                own += shared + o; mates += m; n++;
                totals.push(shared + o + m);
            }
        });
    }
    totals.sort((a, b) => a - b);
    return {
        lang, roleStations: n,
        own: Math.round(own / n), mates: Math.round(mates / n), total: Math.round((own + mates) / n),
        min: totals[0], median: totals[Math.floor(totals.length / 2)], max: totals[totals.length - 1],
    };
}

// ── The two modes ──────────────────────────────────────────────────────────

function summarise(results, extraIssues) {
    const issues = [...extraIssues, ...results.flatMap((r) => r.issues)];
    const byCode = {};
    for (const i of issues) {
        const k = `${i.sev} ${i.code}`;
        byCode[k] = (byCode[k] || 0) + 1;
    }
    const pageStats = {};
    for (const lang of LANGS) {
        const pages = results.flatMap((r) => Object.values(r.pages).filter((p) => p.lang === lang));
        const ws = pages.map((p) => p.words).sort((a, b) => a - b);
        pageStats[lang] = ws.length ? {
            pages: ws.length,
            mean: Math.round(ws.reduce((a, b) => a + b, 0) / ws.length),
            median: ws[Math.floor(ws.length / 2)],
            max: ws[ws.length - 1],
            overCap: pages.filter((p) => p.words > p.cap).length,
            target: STUDENT_TARGET, cap: STUDENT_CAP[lang],
        } : null;
    }
    return {
        errors: issues.filter((i) => i.sev === 'E').length,
        warnings: issues.filter((i) => i.sev === 'W').length,
        byCode, pageStats, issues,
    };
}

function scenarioFilter(list) {
    return (st) => !list || !list.length || list.includes(st.scenarioId);
}

/** Lint the catalogue as it stands. */
export function lintCatalogue(ctx, data, opts = {}) {
    ctx.catalogueForWords = data;
    const keep = scenarioFilter(opts.scenarios);
    const stations = stationsOf(data).filter(keep);
    const extra = [];
    const descDone = new Set();
    const results = stations.map((st) => {
        const facts = opts.factsDir ? readFacts(opts.factsDir, st.scenarioId) : null;
        const r = lintStation(ctx, st, { facts, catalogue: true, checkDescription: !descDone.has(st.scenarioId) });
        descDone.add(st.scenarioId);
        if (opts.answerability) r.issues.push(...answerabilityRegressions(ctx, st, opts.answerability.answers));
        return r;
    });
    const optionsDone = new Set();
    for (const st of stations) {
        if (optionsDone.has(st.scenarioId)) continue;
        optionsDone.add(st.scenarioId);
        extra.push(...lintOptions(ctx, st.scenario));
    }
    const counts = LANGS.map((lang) => countAverages(ctx, data, lang));
    return { mode: 'catalogue', stations: results, counts, ...summarise(results, extra) };
}

/** Lint a candidate against its base. */
export function lintCandidate(ctx, base, cand, opts = {}) {
    ctx.catalogueForWords = base;
    const cmp = compareData(base, cand);
    const keep = scenarioFilter(opts.scenarios);
    const baseStations = new Map(stationsOf(base).map((s) => [s.key, s]));
    const candStations = stationsOf(cand);
    const changedKeys = new Set([...cmp.changed.keys()].filter((k) => k.includes('#')));
    // Scenario-level changes put no station in scope. A description is
    // checked with the scenario's first station when that is in scope, and
    // on its own (below) when it is not; character notes on their own.
    const scenarioLevel = [...cmp.changed.entries()].filter(([k]) => k.endsWith(':'))
        .map(([k, addrs]) => ({ id: k.slice(0, -1), addrs: [...addrs] }));
    const descChanged = new Set(scenarioLevel.filter((x) => x.addrs.some((a) => /:description$/.test(a))).map((x) => x.id));
    const characterNotes = scenarioLevel.flatMap((x) => x.addrs.filter((a) => /:characters\[\d+\]\./.test(a)).map((a) => ({ id: x.id, address: a })));
    const extra = [...cmp.issues];
    const baseAnswers = opts.answerability ? opts.answerability.answers : null;
    const results = [];
    for (const st of candStations) {
        if (!changedKeys.has(st.key) || !keep(st)) continue;
        const b = baseStations.get(st.key);
        const facts = opts.factsDir ? readFacts(opts.factsDir, st.scenarioId) : null;
        if (opts.factsDir && !facts) extra.push(issue('W', 'facts-shape', st.key, null, `no ${join(opts.factsDir, st.scenarioId, 'facts.json')}`));
        const r = lintStation(ctx, st, {
            base: b, facts,
            checkIntroduction: cmp.changed.get(st.key).has(st.introduction.address),
            checkDescription: descChanged.has(st.scenarioId) && st.li === 0,
        });
        const record = baseAnswers || (b ? stationAnswerability(ctx, b) : {});
        r.issues.push(...answerabilityRegressions(ctx, st, record));
        r.changed = [...cmp.changed.get(st.key)];
        results.push(r);
    }
    for (const note of characterNotes) {
        if (keep({ scenarioId: note.id })) extra.push(...checkCharacterNote(ctx, cand, note, opts.factsDir));
    }
    for (const x of scenarioLevel) {
        const changedOptions = new Set(x.addrs.filter((a) => /:decisionPoints\[\d+\]\.options\[\d+\]\.text$/.test(a)));
        const sc = candStations.find((s) => s.scenarioId === x.id);
        if (changedOptions.size && sc && keep({ scenarioId: x.id })) extra.push(...lintOptions(ctx, sc.scenario, changedOptions));
    }
    // A rewritten description whose scenario has no station in scope.
    for (const id of descChanged) {
        if (results.some((r) => r.station.key === `${id}#0`) || !keep({ scenarioId: id })) continue;
        const st = candStations.find((s) => s.scenarioId === id);
        if (!st) continue;
        for (const lang of LANGS) {
            extra.push(...analyseField(ctx, { field: 'description', role: null, lang, text: textOf(st.description.value, lang), address: st.description.address }).issues);
        }
    }
    for (const id of opts.scenarios || []) {
        if (!candStations.some((s) => s.scenarioId === id && (changedKeys.has(s.key) || descChanged.has(id)
            || characterNotes.some((n) => n.id === id)))) {
            extra.push(issue('W', 'scope', id, null, 'no change to this scenario in the candidate'));
        }
    }
    const outside = [...cmp.touched].filter((id) => opts.scenarios && opts.scenarios.length && !opts.scenarios.includes(id));
    for (const id of outside) extra.push(issue('W', 'scope', id, null, 'changed in the candidate but not checked (not in --scenario)'));
    return { mode: 'candidate', stations: results, ...summarise(results, extra) };
}

// ── Report ─────────────────────────────────────────────────────────────────

const pad = (s, n) => String(s).padEnd(n);

/** "ok", or the codes of the issues at an address, a language named when only one has it. */
function statusOf(issues, address) {
    const mine = issues.filter((i) => i.address === address);
    if (!mine.length) return 'ok';
    const part = (sev) => {
        const codes = new Map();
        for (const i of mine.filter((x) => x.sev === sev)) {
            if (!codes.has(i.code)) codes.set(i.code, new Set());
            codes.get(i.code).add(i.lang || 'en+el');
        }
        return [...codes].map(([c, ls]) => (ls.has('en+el') || ls.size === 2) ? c : `${c}(${[...ls][0]})`).join(' ');
    };
    const e = part('E'), w = part('W');
    return [e && 'ERR ' + e, w && 'warn ' + w].filter(Boolean).join(' | ');
}

const shownTerm = (t) => (/[\n\t]/.test(t) ? JSON.stringify(t) : t);

export function formatReport(result, opts = {}) {
    const lines = [];
    if (!opts.brief) {
        for (const r of result.stations) {
            const st = r.station;
            lines.push('');
            lines.push(`== ${st.key}  ${st.locId}  (${st.name})${r.changed ? '  changed: ' + r.changed.length + ' field(s)' : ''}`);
            lines.push('   ' + pad('role', 10) + pad('field', 13) + pad('EN words', 10) + pad('sent', 6) + pad('EL words', 10) + pad('sent', 6) + 'status');
            const byKey = new Map();
            for (const row of r.rows) {
                const k = (row.role || '-') + '|' + row.field;
                if (!byKey.has(k)) byKey.set(k, {});
                byKey.get(k)[row.lang] = row;
            }
            const cell = (row) => (row ? pad(`${row.words}/${row.budget}`, 10) + pad(row.maxSentence || '-', 6) : pad('', 16));
            for (const [k, v] of byKey) {
                const [role, field] = k.split('|');
                const row = v.en || v.el;
                lines.push('   ' + pad(role, 10) + pad(field, 13) + cell(v.en) + cell(v.el) + statusOf(r.issues, row.address));
            }
            for (const role of ROLES) {
                const en = r.pages[`${role}.en`], el = r.pages[`${role}.el`];
                const pc = (p) => pad(`${p.words}/${p.cap}`, 10) + pad(p.meanSentence.toFixed(1), 6);
                const st2 = [en, el].map((p) => (p.words > p.cap ? `over the cap(${p.lang})` : '') + (p.meanSentence > SENTENCE.mean ? ` mean sentence(${p.lang})` : '')).join(' ').trim();
                lines.push('   ' + pad(role, 10) + pad('PAGE', 13) + pc(en) + pc(el) + (st2 ? 'ERR ' + st2 : 'ok'));
            }
            if (r.briefs && r.briefs.en) {
                const b = (x) => pad(`${x.words}/${x.cap}`, 16);
                const over = ['en', 'el'].filter((l) => r.briefs[l].words > r.briefs[l].cap);
                lines.push('   ' + pad('team', 10) + pad('SYMMETRIC', 13) + b(r.briefs.en) + b(r.briefs.el) + (over.length ? 'ERR over the cap(' + over.join(',') + ')' : 'ok'));
            }
            const t = r.terms.roles;
            lines.push('   grading terms from the clues, EN+EL (* = no other role\'s clue earns it, ~ = weak; counted: the facts the * terms stand for):');
            for (const role of ROLES) {
                const x = t[role];
                const uniq = new Set(x.unique);
                const weak = new Set(x.junk);
                lines.push('     ' + pad(role, 10) + (x.terms.map((w) => (weak.has(w) ? '~' : '') + (uniq.has(w) ? '*' : '') + shownTerm(w)).join(', ') || '(none)')
                    + (x.terms.length ? `  [counted ${x.counted.length}]` : ''));
                if (x.base) {
                    lines.push('     ' + pad('', 10) + `base: ${x.base.map(shownTerm).join(', ') || '(none)'}`);
                }
            }
        }
    }
    if (result.counts) {
        lines.push('');
        lines.push('count.mjs cross-check (every whitespace token; vocabulary, key information, tone and overlays included):');
        for (const c of result.counts) {
            lines.push(`   ${c.lang.toUpperCase()}: role-station briefings ${c.roleStations} | avg own words ${c.own} | avg teammates' pieces ${c.mates} | avg total ${c.total} | total min ${c.min} median ${c.median} max ${c.max}`);
        }
    }
    lines.push('');
    lines.push('student page (station line + the role\'s six fields), against the target mean ' + STUDENT_TARGET + ':');
    for (const lang of LANGS) {
        const p = result.pageStats[lang];
        if (p) lines.push(`   ${lang.toUpperCase()}: ${p.pages} pages | mean ${p.mean} | median ${p.median} | max ${p.max} | over the cap of ${p.cap}: ${p.overCap}`);
    }
    if (!opts.brief) {
        for (const sev of ['E', 'W']) {
            const list = result.issues.filter((i) => i.sev === sev);
            if (!list.length) continue;
            lines.push('');
            lines.push(sev === 'E' ? `ERRORS (${list.length})` : `WARNINGS (${list.length})`);
            for (const i of list) lines.push(`  ${pad(i.code, 15)} ${i.address}${i.lang ? ' [' + i.lang + ']' : ''}  ${i.msg}`);
        }
    }
    lines.push('');
    lines.push('by check: ' + (Object.keys(result.byCode).sort().map((k) => `${k} ${result.byCode[k]}`).join(' · ') || 'none'));
    lines.push(`RESULT: ${result.errors} error(s), ${result.warnings} warning(s) in ${result.stations.length} station(s) (${result.mode} mode)`);
    return lines.join('\n');
}

// ── Command line ───────────────────────────────────────────────────────────

function parseArgs(argv) {
    const o = { scenarios: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const val = () => {
            const v = argv[++i];
            if (v === undefined) throw new Error(`${a} needs a value`);
            return v;
        };
        if (a === '--candidate') o.candidate = val();
        else if (a === '--base') o.base = val();
        else if (a === '--facts') o.facts = val();
        else if (a === '--scenario') o.scenarios.push(val());
        else if (a === '--catalogue') o.catalogue = true;
        else if (a === '--data') o.data = val();
        else if (a === '--answerability') o.answerability = val();
        else if (a === '--write-answerability') o.writeAnswerability = val();
        else if (a === '--json') o.json = val();
        else if (a === '--brief') o.brief = true;
        else if (a === '--repo') o.repo = val();
        else if (a === '--help' || a === '-h') o.help = true;
        else throw new Error('unknown argument ' + a);
    }
    return o;
}

function usage() {
    const src = readFileSync(fileURLToPath(import.meta.url), 'utf8');
    const head = src.slice(src.indexOf('/**') + 3, src.indexOf(' * WHAT IS COUNTED'));
    return head.split('\n').map((l) => l.replace(/^ \* ?/, '')).join('\n');
}

export function main(argv) {
    let o;
    try { o = parseArgs(argv); } catch (e) { console.error(e.message + '\n'); console.error(usage()); return 2; }
    if (o.help || (!o.candidate && !o.catalogue && !o.writeAnswerability)) { console.log(usage()); return o.help ? 0 : 2; }
    const repo = o.repo ? resolve(o.repo) : DEFAULT_REPO;
    const ctx = loadLintContext(repo);
    if (o.writeAnswerability) {
        const base = readDataText(repo, o.base);
        const rec = answerabilityOf(ctx, parseScenariosData(base.text), base.label);
        writeFileSync(o.writeAnswerability, JSON.stringify(rec, null, 2) + '\n');
        const s = rec.summary;
        console.log(`answerability of ${base.label}: ${s.answers} answers | findable ${s.findable} (fixed sources ${s.fixed}, texts only ${s.textsOnly}) | nowhere ${s.nowhere}`);
        console.log('written to ' + resolve(o.writeAnswerability));
        return 0;
    }
    const answerability = o.answerability ? JSON.parse(readFileSync(o.answerability, 'utf8')) : null;
    // A --scenario that names no scenario of the data is a usage error: a
    // mistyped id would otherwise check nothing and pass.
    const unknownScenarios = (...datas) => {
        const ids = new Set(datas.flatMap((d) => Object.values(d).flatMap((s) => ((s && s.scenarios) || []).map((x) => x && x.id))));
        const bad = o.scenarios.filter((id) => !ids.has(id));
        if (bad.length) console.error(`--scenario names no scenario of the data: ${bad.join(', ')}`);
        return bad.length > 0;
    };
    let result;
    if (o.candidate) {
        const base = readDataText(repo, o.base);
        const cand = { text: readFileSync(o.candidate, 'utf8'), label: resolve(o.candidate) };
        const baseData = parseScenariosData(base.text), candData = parseScenariosData(cand.text);
        if (unknownScenarios(baseData, candData)) return 2;
        result = lintCandidate(ctx, baseData, candData, { scenarios: o.scenarios, factsDir: o.facts, answerability });
        console.log(`prescene-lint · candidate ${cand.label}\n  base ${base.label}${answerability ? '\n  answerability baseline ' + resolve(o.answerability) + ' (' + answerability.base + ')' : '\n  answerability measured live on the base'}${o.facts ? '\n  facts ' + resolve(o.facts) : ''}`);
    } else {
        const data = o.data ? { text: readFileSync(o.data, 'utf8'), label: resolve(o.data) } : { text: readFileSync(ctx.paths.data, 'utf8'), label: ctx.paths.data };
        const parsed = parseScenariosData(data.text);
        if (unknownScenarios(parsed)) return 2;
        result = lintCatalogue(ctx, parsed, { scenarios: o.scenarios, factsDir: o.facts, answerability });
        console.log(`prescene-lint · catalogue ${data.label}`);
    }
    console.log(formatReport(result, { brief: o.brief }));
    if (o.json) {
        const slim = {
            mode: result.mode, errors: result.errors, warnings: result.warnings, byCode: result.byCode,
            pageStats: result.pageStats, counts: result.counts || null, issues: result.issues,
            stations: result.stations.map((r) => ({
                key: r.station.key, locId: r.station.locId, changed: r.changed || null, pages: r.pages,
                fields: r.rows.map((x) => ({ role: x.role, field: x.field, lang: x.lang, address: x.address, words: x.words, budget: x.budget, maxSentence: x.maxSentence })),
                terms: r.terms.roles,
            })),
        };
        writeFileSync(o.json, JSON.stringify(slim, null, 2) + '\n');
    }
    return result.errors ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
