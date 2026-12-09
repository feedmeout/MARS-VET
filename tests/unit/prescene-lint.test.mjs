/**
 * scripts/prescene-lint.mjs, the checker for the pre-scene rewrite, on small
 * fixtures: a good candidate passes, and each rule fails a candidate that
 * breaks only that rule.
 *
 * The fixture is one scenario of one station, listed in both subjects (as
 * the Week 0 training scenario is), with long "base" texts and a rewritten
 * candidate that keeps every rule: the station line, four roles' six fields
 * in EN and EL, a fact ledger (facts.json, written to a temporary folder),
 * and a writing-task answer that only a clue holds. Each case below takes the
 * good candidate, changes one thing and expects that rule's code.
 *
 * Also checked: the pieces the lint lifts out of the app's own files (the
 * grading terms of app.js, against app.js loaded whole as
 * scenario-grading-data.test.mjs loads it, for every location of the
 * catalogue; Week 0's pinned frame, app.js _teamWordedPiece, against the same
 * app; the grader's term match, js/cases-framework.js hasTerm; the kit's deAR
 * and task split from hub.html; the copy rules of tests/audit-copy.mjs; the
 * Greek plural pattern of greek-student-voice.test.mjs), the brace matcher
 * they rest on, the word, sentence and number helpers, the count.mjs
 * cross-check, and the command line's exit code for an unknown --scenario.
 *
 * A new tool, so there is no unfixed tree to fail against. Each rule case was
 * checked against a lint with that rule's line deleted (budget-field,
 * marker, numbers, kit-job, terms-unique, facts-gone): the case fails.
 * The cases added on 3 Dec 2026 after the review (key-info, Week 0's frame,
 * the three terms-unique cases, the currency, exit 2) were run against the
 * lint as it stood before them: 7 of 55 fail, the other 48 pass.
 *
 * Updated on 8 December 2026 for the limits the review of the reading cut
 * set on 7 Dec 2026 (seam PRESCENE-TEXT-V2): a student meets at most 90
 * words before the scene and a Symmetric brief holds at most 150, no
 * sentence runs past 15 words (a key detail's first, which the open demo
 * says as one line, past 20), a piece tells at most two numbers and speaks in
 * the frames «My record shows…» and «It does not show…», and decision options
 * are short. The good candidate was rewritten to those limits; the cases for
 * the cap, the sentence, the clue line, the field budgets and keyInformation
 * (now an error) moved with them; "missing" now asks only for the station
 * line and a role's timeframe, clue and key detail (a witness, scene or job
 * may be empty); and the cases for the frames, the numbers a piece tells, the
 * Symmetric brief, the decision options and the key detail's first sentence
 * are new. Against the lint as it stood on main (6ebf5ef), 15 of the 59 cases
 * fail and the other 44 pass.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
    loadLintContext, lintCandidate, lintCatalogue, compareData, answerabilityOf, countAverages,
    sentenceLengths, numberTokens, wordCount, budgetFor, stationsOf, tokenFound, findAnswer, main,
} from '../../scripts/prescene-lint.mjs';
import { matchBracket, liftMethod, skipRegex, parseScenariosData } from '../../scripts/prescene-sources.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const ctx = loadLintContext(repo);

const clone = (v) => JSON.parse(JSON.stringify(v));
const bi = (en, el) => ({ en, el });

// ── the fixture ────────────────────────────────────────────────────────────

const LONG = 'The technician races across town in the old van while the owner waits and the seafood warms in the dead cooler. ';
const ROLE_FIELDS = ['timeframe', 'witness', 'scene', 'keyDetail'];

function baseScenario() {
    const persp = (r) => ({
        timeframe: bi('Saturday, 7:30 PM', 'Σάββατο, 7:30 μ.μ.'),
        witness: bi(`You are the ${r}. ` + LONG, `Είσαι ο ρόλος. ` + LONG),
        scene: bi(LONG + LONG, LONG + LONG),
        keyDetail: bi('Long ago a smaller valve failed. ' + LONG, 'Πριν χρόνια χάλασε. ' + LONG),
        emotionalTone: 'focused',
        arVisuals: { overlays: ['timeline_bar'] },
    });
    return {
        id: 'fixture-01',
        name: bi('Fixture', 'Δοκιμή'),
        description: bi('A fixture for the lint.', 'Δοκιμή για τον έλεγχο.'),
        week: 1,
        decisionPoints: [],
        characters: [{
            id: 'vasia', name: 'Vasia Economou', role: bi('Inspector', 'Επιθεωρήτρια'),
            description: bi('The district food inspector.', 'Η επιθεωρήτρια τροφίμων της περιοχής.'),
            keyInfo: bi('Food kept above 5C for 2 hours must be thrown away.', 'Τρόφιμα πάνω από 5C για 2 ώρες πετιούνται.'),
        }],
        locations: [{
            id: 'fixture-loc',
            name: bi('The Cold Room', 'Ο Θάλαμος'),
            keyInformation: [bi('Key fact one.', 'Βασικό στοιχείο.')],
            content: {
                scenario: bi('It is Saturday night and the cooler is dead. Use AR view to confirm the failure. The suction reads 0.5 bar. ' + LONG,
                    'Σάββατο βράδυ. Χρησιμοποιήστε την προβολή AR. Η πίεση είναι 0.5 bar. ' + LONG),
                introduction: bi('Saturday night. Racing across town.', 'Σάββατο βράδυ. Τρέχετε στην άλλη άκρη.'),
                roleExclusiveInfo: {
                    navigator: bi('NAVIGATOR ONLY: ' + LONG + 'Call at 7:12 PM. Van code VX42.', 'ΜΟΝΟ ΠΛΟΗΓΟΣ: ' + LONG + 'Κλήση 7:12. Κωδικός VX42.'),
                    narrator: bi('NARRATOR ONLY: ' + LONG + 'A wedding on Sunday at Villa Rosa.', 'ΜΟΝΟ ΑΦΗΓΗΤΗΣ: ' + LONG + 'Γάμος την Κυριακή στη Βίλα Ρόζα.'),
                    recorder: bi('RECORDER ONLY: ' + LONG + 'The correct valve TES12 is at the warehouse; courier by 22:00, maybe tomorrow.', 'ΜΟΝΟ ΚΑΤΑΓΡΑΦΕΑΣ: ' + LONG + 'Η σωστή βαλβίδα TES12, κούριερ έως 22:00.'),
                    critic: bi('CRITIC ONLY: ' + LONG + 'A warning in March; closure 3-5 days.', 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: ' + LONG + 'Σύσταση τον Μάρτιο· κλείσιμο 3-5 ημέρες.'),
                },
                roleInstructions: {
                    navigator: bi('1. Lead the team. 2. Watch the time. 3. Report.', '1. Οδήγησε. 2. Πρόσεχε. 3. Ανάφερε.'),
                    narrator: bi('1. Tell the story. 2. Read aloud.', '1. Πες. 2. Διάβασε.'),
                    recorder: bi('1. Write. 2. Check.', '1. Γράψε. 2. Έλεγξε.'),
                    critic: bi('1. Question. 2. Sign.', '1. Ρώτα. 2. Υπόγραψε.'),
                },
                narrativePerspectives: {
                    navigator: persp('navigator'), narrator: persp('narrator'), recorder: persp('recorder'), critic: persp('critic'),
                },
                hotspots: [{
                    id: 'h1', label: bi('Suction gauge', 'Μανόμετρο'), observationPrompt: bi('Read the gauge.', 'Διάβασε.'),
                    expectedDiagnosis: bi('Pressure is low.', 'Χαμηλή πίεση.'), roleVisibility: ['navigator'],
                }],
                vocabulary: [{ term: 'expansion valve', definition: bi('A valve that meters refrigerant.', 'Βαλβίδα.') }],
            },
            writingTask: {
                instruction: bi('Write the report.', 'Γράψε την αναφορά.'),
                scaffolding: { high: { template: 'Correct valve: ___\nNotes: ___', answers: [{ accept: { en: ['TES12'], el: ['TES12'] } }, null] } },
            },
        }],
    };
}

/**
 * The rewritten station that keeps every rule (the limits of 7 Dec 2026,
 * seam PRESCENE-TEXT-V2): each clue speaks in the two frames, no piece tells
 * more than two numbers, and the Symmetric brief is 144 words in English and
 * in Greek. Three scenes are a line of their own piece, which the card
 * prints once (seam SAID-ONCE); the Narrator's and the Recorder's jobs are
 * empty, as a station with no job of its own leaves them.
 */
function goodTexts() {
    return {
        station: bi('Saturday night at Taverna Kyma. The cold room has stopped cooling.',
            'Σάββατο βράδυ στην Ταβέρνα Κύμα. Ο ψυκτικός θάλαμος σταμάτησε να ψύχει.'),
        introduction: bi('Saturday, 7:30 PM. The taverna calls: the cold room is not cooling.',
            'Σάββατο, 7:30 μ.μ. Η ταβέρνα τηλεφωνεί: ο θάλαμος δεν ψύχει.'),
        roles: {
            navigator: {
                timeframe: bi('7:30 PM', '7:30 μ.μ.'),
                witness: bi('Michalis, the technician.', 'Ο Μιχάλης, ο τεχνικός.'),
                scene: bi('It does not show if it fits.', 'Δεν δείχνει αν ταιριάζει.'),
                clue: bi('NAVIGATOR ONLY: My record shows the call at 7:12 PM and valve VX42.\nIt does not show if it fits.',
                    'ΜΟΝΟ ΠΛΟΗΓΟΣ: Το αρχείο μου δείχνει την κλήση στις 7:12 μ.μ. και τη βαλβίδα VX42.\nΔεν δείχνει αν ταιριάζει.'),
                keyDetail: bi('A smaller valve failed after 48 hours.', 'Μια μικρότερη βαλβίδα χάλασε μετά από 48 ώρες.'),
                job: bi('Give each option two minutes.', 'Δώσε σε κάθε επιλογή δύο λεπτά.'),
            },
            narrator: {
                timeframe: bi('7:45 PM', '7:45 μ.μ.'),
                witness: bi('Chrysa, the owner.', 'Η Χρύσα, η ιδιοκτήτρια.'),
                scene: bi('It does not show which parts are approved.', 'Δεν δείχνει ποια ανταλλακτικά εγκρίνονται.'),
                clue: bi('NARRATOR ONLY: My record shows a wedding on Sunday at Villa Rosa.\nIt does not show which parts are approved.',
                    'ΜΟΝΟ ΑΦΗΓΗΤΗΣ: Το αρχείο μου δείχνει γάμο την Κυριακή στη Βίλα Ρόζα.\nΔεν δείχνει ποια ανταλλακτικά εγκρίνονται.'),
                keyDetail: bi('You did not renew the maintenance contract.', 'Δεν ανανέωσες το συμβόλαιο συντήρησης.'),
                job: bi('', ''),
            },
            recorder: {
                timeframe: bi('8:00 PM', '8:00 μ.μ.'),
                witness: bi('Thanasis, the dispatcher.', 'Ο Θανάσης, ο υπεύθυνος βάρδιας.'),
                scene: bi('It does not show the van.', 'Δεν δείχνει το βαν.'),
                clue: bi('RECORDER ONLY: My record shows valve TES12 in the warehouse, by courier at 22:00.\nIt does not show the van.',
                    'ΜΟΝΟ ΚΑΤΑΓΡΑΦΕΑΣ: Το αρχείο μου δείχνει τη βαλβίδα TES12 στην αποθήκη, με κούριερ στις 22:00.\nΔεν δείχνει το βαν.'),
                keyDetail: bi('The courier comes only if you call before 20:15.', 'Ο κούριερ έρχεται μόνο αν τηλεφωνήσεις πριν τις 20:15.'),
                job: bi('', ''),
            },
            critic: {
                timeframe: bi('8:15 PM', '8:15 μ.μ.'),
                witness: bi('Vasia, the food inspector.', 'Η Βάσια, η επιθεωρήτρια τροφίμων.'),
                scene: bi('It does not show the call.', 'Δεν δείχνει την κλήση.'),
                clue: bi('CRITIC ONLY: My record shows a March warning; a second closes the kitchen 3-5 days.\nIt does not show the call.',
                    'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: Το αρχείο μου δείχνει σύσταση τον Μάρτιο· δεύτερη κλείνει την κουζίνα 3-5 ημέρες.\nΔεν δείχνει την κλήση.'),
                keyDetail: bi('A false report can cost a licence.', 'Μια ψευδής αναφορά μπορεί να κοστίσει μια άδεια.'),
                job: bi('Ask what nobody knows.', 'Ρώτα τι δεν ξέρει κανείς.'),
            },
        },
    };
}

/** Put a station's texts into a scenario (both sector copies get the same object). */
function applyTexts(sc, texts) {
    const loc = sc.locations[0];
    const c = loc.content;
    c.scenario = texts.station;
    c.introduction = texts.introduction;
    delete loc.keyInformation;
    for (const [r, f] of Object.entries(texts.roles)) {
        c.roleExclusiveInfo[r] = f.clue;
        c.roleInstructions[r] = f.job;
        for (const k of ROLE_FIELDS) c.narrativePerspectives[r][k] = f[k];
    }
    return sc;
}

const dataOf = (sc) => ({
    'hvac-refrigeration': { name: 'HVAC', scenarios: [clone(sc)] },
    tourism: { name: 'Tourism', scenarios: [clone(sc)] },
});

const BASE = dataOf(baseScenario());

const FACTS = {
    scenarioId: 'fixture-01',
    base: 'fixture',
    stations: {
        'fixture-loc': {
            facts: [
                { id: 'F1', statement: 'Taverna Kyma', needs: 'C3', status: 'keep', home: 'station', tokens: { en: ['Taverna Kyma'], el: ['Ταβέρνα Κύμα'] } },
                { id: 'F2', statement: 'the call at 7:12', needs: 'C3', status: 'keep', home: 'navigator.clue', tokens: { en: ['7:12 PM'], el: ['7:12'] } },
                { id: 'F3', statement: 'suction 0.5 bar', needs: 'C1', status: 'scene-only', tokens: { en: ['0.5 bar'], el: ['0.5 bar', '0,5 bar'] } },
                { id: 'X1', statement: 'racing across town', needs: '', status: 'dropped', tokens: { en: ['across town'], el: ['άλλη άκρη'] } },
            ],
        },
    },
};

let factsDir = null;
function writeFacts(facts, conflicts) {
    if (factsDir) rmSync(factsDir, { recursive: true, force: true });
    factsDir = mkdtempSync(join(tmpdir(), 'prescene-lint-'));
    mkdirSync(join(factsDir, 'fixture-01'));
    writeFileSync(join(factsDir, 'fixture-01', 'facts.json'), JSON.stringify(facts));
    if (conflicts) writeFileSync(join(factsDir, 'fixture-01', 'conflicts.md'), conflicts);
    return factsDir;
}

/** Lint the good candidate after `change(texts, scenario)`; facts and conflicts.md optional. */
function lintWith(change, { facts = FACTS, both = true, conflicts = null } = {}) {
    const texts = goodTexts();
    const sc = baseScenario();
    const extra = change ? change(texts, sc) : null;
    applyTexts(sc, texts);
    if (extra && extra.after) extra.after(sc);
    const cand = both ? dataOf(sc) : { 'hvac-refrigeration': { name: 'HVAC', scenarios: [clone(sc)] }, tourism: { name: 'Tourism', scenarios: [clone(baseScenario())] } };
    if (extra && extra.cand) extra.cand(cand);
    return lintCandidate(ctx, BASE, cand, { factsDir: facts ? writeFacts(facts, conflicts) : null });
}

const codes = (r, sev = 'E') => [...new Set(r.issues.filter((i) => i.sev === sev).map((i) => i.code))].sort();
function expectError(r, code, re) {
    const hit = r.issues.filter((i) => i.sev === 'E' && i.code === code && (!re || re.test(i.msg) || re.test(i.address)));
    assert.ok(hit.length, `expected an error ${code}${re ? ' matching ' + re : ''}; got ${JSON.stringify(r.issues.filter((i) => i.sev === 'E').map((i) => i.code + ': ' + i.msg))}`);
}
function expectWarning(r, code, re) {
    const hit = r.issues.filter((i) => i.sev === 'W' && i.code === code && (!re || re.test(i.msg)));
    assert.ok(hit.length, `expected a warning ${code}; got ${JSON.stringify(r.issues.map((i) => i.sev + ' ' + i.code))}`);
}

test.after(() => { if (factsDir) rmSync(factsDir, { recursive: true, force: true }); });

// ── the good candidate ─────────────────────────────────────────────────────

test('the good candidate passes: no error, every role on its page under the cap', () => {
    const r = lintWith(null);
    assert.deepEqual(codes(r), [], JSON.stringify(r.issues.filter((i) => i.sev === 'E'), null, 1));
    assert.equal(r.errors, 0);
    assert.equal(r.stations.length, 1, 'the one changed station is checked once, not once per subject');
    for (const p of Object.values(r.stations[0].pages)) {
        assert.ok(p.words <= p.cap, `${p.role} ${p.lang}: ${p.words}`);
        assert.ok(p.meanSentence <= 12);
    }
    // The grading terms the real extractor mines from the new clues.
    const t = r.stations[0].terms.roles;
    assert.ok(t.navigator.unique.includes('7:12') && t.navigator.unique.includes('VX42'));
    assert.ok(t.recorder.unique.includes('TES12'));
    assert.ok(t.navigator.base.length > 0, 'the base terms are reported beside the new ones');
});

test('an unchanged candidate checks nothing and passes', () => {
    const r = lintCandidate(ctx, BASE, clone(BASE), {});
    assert.equal(r.stations.length, 0);
    assert.equal(r.errors, 0);
});

// ── addresses and shape ────────────────────────────────────────────────────

test('address: a change outside the allowed addresses (a hotspot) is an error', () => {
    const r = lintWith(() => ({ after: (sc) => { sc.locations[0].content.hotspots[0].label.en = 'Changed'; } }));
    expectError(r, 'address', /hotspots/);
});

test('address: a new key, even under content, is an error', () => {
    const r = lintWith(() => ({ after: (sc) => { sc.locations[0].content.zzTest = bi('a', 'b'); } }));
    expectError(r, 'address', /zzTest/);
});

test('shape: a value that is not { en, el } is an error', () => {
    const r = lintWith((t) => { t.roles.critic.witness = 'Just English.'; });
    expectError(r, 'shape', /narrativePerspectives\.critic\.witness/);
});

test('shape: keyInformation may be deleted, not rewritten', () => {
    const r = lintWith(() => ({ after: (sc) => { sc.locations[0].keyInformation = [bi('New', 'Νέο')]; } }));
    expectError(r, 'shape', /keyInformation/);
});

test('key-info: a rewritten station that keeps its keyInformation is an error', () => {
    // Its panel shows before the scene, beside the station's texts: the page
    // the student meets would run past the cap (review of 7 Dec 2026).
    assert.ok(!lintWith(null).issues.some((i) => i.code === 'key-info'), 'deleted, as the good candidate does');
    const kept = lintWith(() => ({ after: (sc) => { sc.locations[0].keyInformation = baseScenario().locations[0].keyInformation; } }));
    expectError(kept, 'key-info', /keeps keyInformation/);
});

test('shape: a scenario listed in two subjects must stay the same in both', () => {
    const r = lintWith(null, { both: false });
    expectError(r, 'shape', /differ/);
});

test('a rewritten scenario description is checked even with no station in scope', () => {
    const cand = clone(BASE);
    const long = 'The walk-in cooler of a busy taverna has stopped cooling on a Saturday night and the whole team has to decide together whether to repair it now or wait for parts.';
    for (const sector of Object.keys(cand)) cand[sector].scenarios[0].description = bi(long, 'Ο θάλαμος σταμάτησε.');
    const r = lintCandidate(ctx, BASE, cand, {});
    assert.equal(r.stations.length, 0);
    assert.ok(r.issues.some((i) => i.code === 'budget-field' && i.address === 'fixture-01:description' && i.lang === 'en'));
});

test('character notes (keyInfo, description) may change for alignment: no budget, but copy rules, numbers and conflicts.md', () => {
    const LONG_NOTE = 'Food kept above 7C must be thrown away; the inspector excuses a short rise only with a written timeline, immediate action and a technician report that names every part used during the repair.';
    const LONG_NOTE_EL = 'Τρόφιμα πάνω από 7C πετιούνται· η επιθεωρήτρια δέχεται σύντομη άνοδο μόνο με γραπτό χρονολόγιο, άμεση δράση και αναφορά τεχνικού.';
    const realign = (sc) => { sc.characters[0].keyInfo = bi(LONG_NOTE, LONG_NOTE_EL); };
    const unlisted = lintWith(() => ({ after: realign }));
    assert.ok(!unlisted.issues.some((i) => i.code === 'address'), 'the address is allowed');
    assert.ok(!unlisted.issues.some((i) => /characters/.test(i.address) && /budget/.test(i.code)), 'no word budget');
    expectWarning(unlisted, 'conflicts', /does not exist/);
    const listed = lintWith(() => ({ after: realign }), { conflicts: '| K1 | `fixture-01:characters[0].keyInfo` | drift | +7C |\n' });
    assert.ok(!listed.issues.some((i) => i.code === 'conflicts'), 'listed in conflicts.md: no warning');
    assert.equal(listed.errors, 0);
    const notNamed = lintWith(() => ({ after: realign }), { conflicts: '# Conflicts\nnone\n' });
    expectWarning(notNamed, 'conflicts', /does not name fixture-01:characters\[0\]\.keyInfo/);
    const copy = lintWith(() => ({ after: (sc) => { sc.characters[0].description = bi('This inspector is strict.', 'Η επιθεωρήτρια είναι αυστηρή.'); } }));
    expectError(copy, 'copy', /\[demonstrative\]/);
    const numbers = lintWith(() => ({ after: (sc) => { sc.characters[0].keyInfo = bi('Above 7C for 2 hours.', 'Πάνω από 7C για 3 ώρες.'); } }));
    expectError(numbers, 'numbers', /only in EN \[2\], only in EL \[3\]/);
    const name = lintWith(() => ({ after: (sc) => { sc.characters[0].name = 'Vasia Oikonomou'; } }));
    expectError(name, 'address', /characters\[0\]\.name/);
});

test('missing: the station line, and a role\'s timeframe, clue and key detail, in both languages', () => {
    const key = lintWith((t) => { t.roles.narrator.keyDetail = bi('You did not renew the maintenance contract.', ''); });
    expectError(key, 'missing', /narrator's keyDetail/);
    const when = lintWith((t) => { t.roles.critic.timeframe = bi('', ''); });
    expectError(when, 'missing', /critic's timeframe/);
    // A witness, scene or job line may be empty: the card then shows none.
    const none = lintWith((t) => { t.roles.narrator.scene = bi('', ''); t.roles.critic.job = bi('', ''); t.roles.recorder.witness = bi('', ''); });
    assert.ok(!none.issues.some((i) => i.code === 'missing'), JSON.stringify(none.issues.filter((i) => i.code === 'missing')));
});

// ── budgets, sentences, the clue's lines ───────────────────────────────────

test('budget-field: a field over its words budget', () => {
    const r = lintWith((t) => { t.roles.navigator.witness = bi('You are Michalis, the senior technician from the north. You stay calm and you never rush a job.', t.roles.navigator.witness.el); });
    expectError(r, 'budget-field', /18 words, budget 10/);
});

test('budget-student: a page over the cap of 90 although every field is within its budget', () => {
    const n = (k, w) => Array.from({ length: k }, () => Array.from({ length: w }, () => 'word').join(' ') + '.').join(' ');
    const r = lintWith((t) => {
        const R = t.roles.navigator;
        t.station = bi(n(2, 9), t.station.el);
        R.timeframe = bi('Saturday at half past seven', R.timeframe.el);
        R.witness = bi(n(2, 5), R.witness.el);
        R.scene = bi(n(3, 5), R.scene.el);
        R.clue = bi('NAVIGATOR ONLY: My record shows the call at 7:12 PM and valve VX42.\n' + n(1, 9) + '\nIt does not show ' + n(1, 5), R.clue.el);
        R.keyDetail = bi(n(4, 5), R.keyDetail.el);
        R.job = bi(n(3, 5), R.job.el);
    });
    expectError(r, 'budget-student', /navigator's page is (9[1-9]|1\d\d) words/);
    assert.ok(!r.issues.some((i) => i.code === 'budget-field' && i.lang === 'en'), 'no field is over its own budget');
});

test('budget-symmetric: a Symmetric brief over 150 although every page is under 90', () => {
    // Each role gains a scene of its own (it was a line of the piece): every
    // page stays well under 90, the four together pass 150.
    const r = lintWith((t) => {
        for (const R of Object.values(t.roles)) R.scene = bi('You stand in the kitchen with the owner and the cook.', 'Στέκεσαι στην κουζίνα με την ιδιοκτήτρια και τον μάγειρα.');
    });
    expectError(r, 'budget-symmetric', /Symmetric brief is 1[5-9]\d words/);
    assert.ok(!r.issues.some((i) => i.code === 'budget-student'), 'no page is over its cap');
});

test('sentence-long: a sentence of more than 15 words, or a key detail\'s first sentence of more than 20', () => {
    const r = lintWith((t) => { t.station = bi('Saturday night at Taverna Kyma, where the cold room in the back of the busy kitchen has stopped cooling an hour ago.', t.station.el); });
    expectError(r, 'sentence-long', /sentence of 2\d words/);
    // The key detail's first sentence, which the open demo says as one line, may run to 20.
    const first = lintWith((t) => { t.roles.narrator.keyDetail = bi('You did not renew the maintenance contract with the company in the spring of last year.', 'Δεν ανανέωσες το συμβόλαιο συντήρησης με την εταιρεία την άνοιξη του περασμένου χρόνου.'); });
    assert.ok(!first.issues.some((i) => i.code === 'sentence-long'), JSON.stringify(first.issues.filter((i) => i.code === 'sentence-long')));
    const second = lintWith((t) => { t.roles.narrator.keyDetail = bi('You did not renew it. The company sent a warning in the spring and you never answered the letter at all.', 'Δεν το ανανέωσες. Η εταιρεία έστειλε προειδοποίηση την άνοιξη και δεν απάντησες ποτέ στο γράμμα της.'); });
    expectError(second, 'sentence-long', /sentence of 1[6-9] words \(limit 15\)/);
});

test('sentence-mean: a page whose sentences average over 12 words', () => {
    const s = (w) => Array.from({ length: w }, (x, i) => 'word' + String.fromCharCode(97 + (i % 26))).join(' ') + '.';
    const r = lintWith((t) => {
        const R = t.roles.critic;
        t.station = bi(s(14) + ' ' + s(14), t.station.el);
        R.witness = bi(s(14), R.witness.el);
        R.scene = bi(s(14), R.scene.el);
        R.keyDetail = bi(s(14), R.keyDetail.el);
        R.job = bi(s(14), R.job.el);
        R.clue = bi('CRITIC ONLY: In March the kitchen got a warning about the records of the cold room.\nA second problem closes it for 3-5 days, the rules say.', R.clue.el);
    });
    expectError(r, 'sentence-mean', /critic's page has a mean sentence/);
});

test('clue-lines: more than four fact lines', () => {
    const r = lintWith((t) => { t.roles.recorder.clue = bi('RECORDER ONLY: TES12 is in stock.\nA courier comes.\nBy 22:00.\nCall first.\nPay later.', t.roles.recorder.clue.el); });
    expectError(r, 'clue-lines', /5 fact lines/);
});

test('clue-lines: a fact line over 15 words, and a heading over 8', () => {
    const long = lintWith((t) => { t.roles.recorder.clue = bi('RECORDER ONLY: The correct valve, TES12, is in the warehouse beside the old harbour road to the east.\nA courier can bring it by 22:00.', t.roles.recorder.clue.el); });
    expectError(long, 'clue-lines', /line 1 has 1[6-9] words/);
    const head = lintWith((t) => { t.roles.recorder.clue = bi('RECORDER ONLY: What the parts list on the dispatch screen tells you:\nThe valve TES12 is in stock.\nA courier comes by 22:00.', t.roles.recorder.clue.el); });
    expectError(head, 'clue-lines', /heading line of 10 words/);
});

test('frames: a clue speaks in both frames, each opening a line of its own', () => {
    const noNot = lintWith((t) => { t.roles.recorder.clue = bi('RECORDER ONLY: My record shows valve TES12 in the warehouse, by courier at 22:00.', t.roles.recorder.clue.el); });
    expectError(noNot, 'frames', /"It does not show…"/);
    assert.ok(!noNot.issues.some((i) => i.code === 'frames' && i.lang === 'el'), 'the Greek still has both');
    const inside = lintWith((t) => { t.roles.recorder.clue = bi(t.roles.recorder.clue.en, 'ΜΟΝΟ ΚΑΤΑΓΡΑΦΕΑΣ: Η βαλβίδα TES12 είναι στην αποθήκη· το αρχείο μου δείχνει κούριερ στις 22:00.\nΔεν δείχνει το βαν.'); });
    expectError(inside, 'frames', /"Το αρχείο μου δείχνει…"/);
    // After a heading line the frames still open the fact lines.
    const head = lintWith((t) => { t.roles.recorder.clue = bi('RECORDER ONLY: Parts list:\nMy record shows valve TES12 in the warehouse, by courier at 22:00.\nIt does not show the van.', t.roles.recorder.clue.el); });
    assert.ok(!head.issues.some((i) => i.code === 'frames'), JSON.stringify(head.issues.filter((i) => i.code === 'frames')));
});

test('piece-numbers: a role tells at most two numbers (a code is a name, the timeframe is the piece\'s time)', () => {
    const three = lintWith((t) => { t.roles.navigator.keyDetail = bi('A smaller valve failed after 48 hours, 3 years ago.', 'Μια μικρότερη βαλβίδα χάλασε μετά από 48 ώρες, πριν από 3 χρόνια.'); });
    expectError(three, 'piece-numbers', /navigator tells 3 numbers/);
    // The good navigator tells 7:12 and 48: VX42 is a code, 7:30 PM the piece's time.
    assert.ok(!lintWith(null).issues.some((i) => i.code === 'piece-numbers'));
});

test('option: a decision option over 15 words, or with other numbers in Greek', () => {
    // An option is checked where it changed: the base has one, the candidate rewrites it.
    const base = clone(BASE);
    const opt = (en, el) => [{ id: 'dp1', prompt: bi('Repair now?', 'Επισκευή τώρα;'), options: [{ id: 'o1', text: bi(en, el), isOptimal: true }] }];
    for (const sec of Object.values(base)) sec.scenarios[0].decisionPoints = opt('Wait for the right valve TES12, and close the cold room until the courier comes tonight at ten.', 'Περίμενε τη σωστή βαλβίδα TES12.');
    const run = (en, el) => {
        const sc = applyTexts(baseScenario(), goodTexts());
        sc.decisionPoints = opt(en, el);
        return lintCandidate(ctx, base, dataOf(sc), {});
    };
    expectError(run('Wait for the right valve TES12 and close the cold room until the courier comes at ten tonight.', 'Περίμενε τη βαλβίδα TES12 και κλείσε τον θάλαμο ώσπου να έρθει ο κούριερ.'), 'option', /1[6-9] words, budget 15/);
    expectError(run('Wait for valve TES12; the courier comes by 22:00.', 'Περίμενε τη βαλβίδα TES12· ο κούριερ έρχεται έως τις 23:00.'), 'option', /differ in numbers/);
    const ok = run('Wait for valve TES12; the courier comes by 22:00.', 'Περίμενε τη βαλβίδα TES12· ο κούριερ έρχεται έως τις 22:00.');
    assert.ok(!ok.issues.some((i) => i.address.includes('decisionPoints')), JSON.stringify(ok.issues.filter((i) => i.address.includes('decisionPoints'))));
});

// ── the role marker ────────────────────────────────────────────────────────

test('marker: the clue must open with its role marker', () => {
    const r = lintWith((t) => { t.roles.narrator.clue = bi('Your insurance pays only for approved parts.\nOn Sunday you cater a wedding at Villa Rosa.', t.roles.narrator.clue.el); });
    expectError(r, 'marker', /does not open with the role marker "NARRATOR ONLY:"/);
});

test('marker: another role\'s marker is an error', () => {
    const r = lintWith((t) => { t.roles.narrator.clue = bi(t.roles.narrator.clue.en.replace('NARRATOR ONLY:', 'CRITIC ONLY:'), t.roles.narrator.clue.el); });
    expectError(r, 'marker', /critic's marker/);
});

test('marker: exactly once, at the start', () => {
    const r = lintWith((t) => { t.roles.narrator.clue = bi(t.roles.narrator.clue.en + '\nNARRATOR ONLY: and more.', t.roles.narrator.clue.el); });
    expectError(r, 'marker', /more role marker/);
});

test('marker: one space after the marker, the first line on the same line', () => {
    const newline = lintWith((t) => { t.roles.navigator.clue = bi(t.roles.navigator.clue.en.replace('NAVIGATOR ONLY: ', 'NAVIGATOR ONLY:\n'), t.roles.navigator.clue.el); });
    expectError(newline, 'marker', /write the marker as "NAVIGATOR ONLY: "/);
    const two = lintWith((t) => { t.roles.navigator.clue = bi(t.roles.navigator.clue.en, t.roles.navigator.clue.el.replace('ΜΟΝΟ ΠΛΟΗΓΟΣ: ', 'ΜΟΝΟ ΠΛΟΗΓΟΣ:  ')); });
    expectError(two, 'marker', /write the marker as "ΜΟΝΟ ΠΛΟΗΓΟΣ: "/);
});

test('marker: in the form the base uses ("NAVIGATOR ONLY: ", not "Navigator only: ")', () => {
    const r = lintWith((t) => { t.roles.navigator.clue = bi(t.roles.navigator.clue.en.replace('NAVIGATOR ONLY:', 'Navigator only:'), t.roles.navigator.clue.el); });
    expectError(r, 'marker', /not in the base's form/);
});

// ── numbers, ranges, copy, interface, the kit ──────────────────────────────

test('numbers: EN and EL carry the same numbers', () => {
    const r = lintWith((t) => { t.roles.navigator.keyDetail = bi(t.roles.navigator.keyDetail.en, t.roles.navigator.keyDetail.el.replace('48', '40')); });
    expectError(r, 'numbers', /only in EN \[48\], only in EL \[40\]/);
});

test('numbers: thousands written the Greek way still agree', () => {
    const r = lintWith((t) => { t.roles.narrator.keyDetail = bi('The wedding is worth €8,000.', 'Ο γάμος αξίζει 8.000 €.'); });
    assert.ok(!r.issues.some((i) => i.code === 'numbers'));
});

test('range-dash: a range written with a dash', () => {
    const r = lintWith((t) => { t.roles.critic.clue = bi('CRITIC ONLY: The kitchen got a warning in March.\nA second problem closes it for 3–5 days.', t.roles.critic.clue.el.replace('3-5', '3–5')); });
    expectError(r, 'range-dash', /3–5/);
});

test('copy: the rules of tests/audit-copy.mjs (here "this") apply to the English', () => {
    const r = lintWith((t) => { t.roles.critic.scene = bi('This kitchen is busy tonight.', t.roles.critic.scene.el); });
    expectError(r, 'copy', /\[demonstrative\]/);
});

test('screen-control: no text sends the student to a control', () => {
    const r = lintWith((t) => { t.roles.recorder.job = bi('Tap the share button when you are done.', t.roles.recorder.job.el); });
    expectError(r, 'screen-control', /share button|control/);
});

test('kit-deAR: the station line holds no AR wording (the printed kit would rewrite it)', () => {
    const r = lintWith((t) => { t.station = bi('Open the AR view and look at the cooler. Your team must choose.', t.station.el); });
    expectError(r, 'kit-deAR');
});

test('kit-job: a numbered job of three items, or one the task split cuts, is an error; two numbered items warn', () => {
    const three = lintWith((t) => { t.roles.navigator.job = bi('1. Check the valve. 2. Ask the owner. 3. Write it down.', t.roles.navigator.job.el); });
    expectError(three, 'kit-job', /gives 3 items/);
    const cut = lintWith((t) => { t.roles.navigator.job = bi('Stop the vote at 8. Then count the hands.', t.roles.navigator.job.el); });
    expectError(cut, 'kit-job', /gives 2 items/);
    const two = lintWith((t) => { t.roles.navigator.job = bi('1. Check the valve. 2. Ask the owner.', t.roles.navigator.job.el); });
    assert.ok(!two.issues.some((i) => i.sev === 'E' && i.code === 'kit-job'));
    expectWarning(two, 'kit-job', /numbered/);
});

// ── Greek ──────────────────────────────────────────────────────────────────

test('greek-plural and greek-latin are warnings', () => {
    const r = lintWith((t) => { t.roles.critic.scene = bi(t.roles.critic.scene.en, 'Φτάνετε και ελέγχετε το firmware.'); });
    expectWarning(r, 'greek-plural', /Φτάνετε/);
    expectWarning(r, 'greek-latin', /firmware/);
    assert.equal(r.errors, 0, 'warnings do not fail the lint');
});

// ── Week 0's pinned frame ──────────────────────────────────────────────────

test('Week 0: the pinned frame of a piece is not held against the writer (copy rules, Greek plural); the rest is', () => {
    const FRAME = bi('NAVIGATOR ONLY: Your torn piece of the calibration report reads:\n"09:00 — Inspector Pixel loaded VX42 at 7:12 PM."\n\nShare this with your team.',
        'ΜΟΝΟ ΠΛΟΗΓΟΣ: Το κομμάτι της αναφοράς σας γράφει:\n«09:00 — Ο Επιθεωρητής Pixel φόρτωσε το VX42 στις 7:12 μ.μ.»\n\nΜοιραστείτε το με την ομάδα σας.');
    const lintAs = (week, id, change) => {
        const texts = goodTexts();
        texts.roles.navigator.clue = clone(FRAME);
        if (change) change(texts);
        const sc = applyTexts(baseScenario(), texts);
        sc.week = week;
        sc.id = id;
        const r = lintCatalogue(ctx, dataOf(sc));
        const piece = r.issues.filter((i) => i.address === `${id}#0:content.roleExclusiveInfo.navigator`);
        return { r, piece, id };
    };
    const w0 = lintAs(0, 'week0-fixture');
    assert.deepEqual(w0.piece.filter((i) => i.code === 'copy' || i.code === 'greek-plural'), [], JSON.stringify(w0.piece));
    // The same piece outside Week 0 is the writer's own text.
    const w1 = lintAs(1, 'fixture-01');
    assert.ok(w1.piece.some((i) => i.sev === 'E' && i.code === 'copy' && /\[demonstrative\] "this"/.test(i.msg)), JSON.stringify(w1.piece));
    assert.ok(w1.piece.some((i) => i.code === 'greek-plural' && /σας/.test(i.msg) && /Μοιραστείτε/.test(i.msg)));
    // In Week 0 a plural of the writer's own still warns, and the line in another field is an error.
    const own = lintAs(0, 'week0-fixture', (t) => {
        t.roles.navigator.clue.el = t.roles.navigator.clue.el.replace('Ο Επιθεωρητής Pixel φόρτωσε', 'Ελέγξτε');
        t.roles.navigator.job = bi('Share this with your team.', 'Μοιράσου το με την ομάδα σου.');
    });
    const plural = own.piece.filter((i) => i.code === 'greek-plural');
    assert.equal(plural.length, 1);
    assert.match(plural[0].msg, /: Ελέγξτε \(/, 'only the writer\'s own plural');
    assert.ok(own.r.issues.some((i) => i.code === 'copy' && i.address === 'week0-fixture#0:content.roleInstructions.navigator'));
    // The frame is the one app.js matches: the lifted _teamWordedPiece is the app's own.
    const appTeamWorded = vm.runInContext('MARSVETApp._teamWordedPiece', appWhole());
    for (const text of [FRAME.en.replace('NAVIGATOR ONLY: ', ''), FRAME.el.replace('ΜΟΝΟ ΠΛΟΗΓΟΣ: ', ''),
        'Το κομμάτι της αναφοράς σας γράφει:\n«09:10»\n\nΜοιράσου το με την ομάδα σου.', 'Your official route code is MA-45.\nThe form asks for it.']) {
        assert.equal(ctx.teamWorded(text), appTeamWorded(text));
    }
    assert.equal(ctx.teamWorded(FRAME.en.replace('NAVIGATOR ONLY: ', '')), 'The torn piece of the calibration report reads:\n"09:00 — Inspector Pixel loaded VX42 at 7:12 PM."');
});

// ── grading terms ──────────────────────────────────────────────────────────

test('terms-unique: a clue whose terms another role also has', () => {
    const r = lintWith((t) => { t.roles.critic.clue = bi('CRITIC ONLY: The call came at 7:12 PM.\nThe van code is VX42.', 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: Η κλήση ήρθε στις 7:12 μ.μ.\nΟ κωδικός είναι VX42.'); });
    expectError(r, 'terms-unique', /critic's clue yields 0 terms/);
});

test('terms-empty: a clue the extractor mines nothing from', () => {
    const r = lintWith((t) => { t.roles.critic.clue = bi('CRITIC ONLY: the kitchen got a warning.\na second problem would close it.', 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: η κουζίνα πήρε σύσταση.\nένα δεύτερο πρόβλημα την κλείνει.'); });
    expectError(r, 'terms-empty', /critic/);
});

test('terms-name: a term only one role has that names a character is a warning', () => {
    const r = lintWith((t) => {
        t.roles.critic.clue = bi('CRITIC ONLY: Vasia Economou warned the kitchen in March.\nA second problem closes it for 3-5 days.',
            'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: Η Βάσια Οικονόμου προειδοποίησε την κουζίνα τον Μάρτιο.\nΈνα δεύτερο πρόβλημα την κλείνει για 3-5 ημέρες.');
    });
    expectWarning(r, 'terms-name', /Vasia/);
    assert.ok(!r.issues.some((i) => i.sev === 'E' && i.code.startsWith('terms')), 'a warning, not an error');
    const good = lintWith(null);
    assert.ok(!good.issues.some((i) => i.code === 'terms-name'), 'the good candidate names no character in its terms');
});

test('terms-junk and number-shared are warnings', () => {
    const junk = lintWith((t) => { t.roles.recorder.clue = bi('RECORDER ONLY: Tomorrow the valve TES12 arrives.\nA courier can bring it by 22:00.', t.roles.recorder.clue.el); });
    expectWarning(junk, 'terms-junk', /Tomorrow/);
    const shared = lintWith((t) => {
        t.roles.critic.clue = bi('CRITIC ONLY: The kitchen got a warning in March.\nThe last check took 48 minutes.', 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: Η κουζίνα πήρε σύσταση τον Μάρτιο.\nΟ τελευταίος έλεγχος κράτησε 48 λεπτά.');
        t.roles.navigator.clue = bi('NAVIGATOR ONLY: From the dispatch log:\nThe call came at 7:12 PM, 48 minutes late.\nYour van holds the spare valve VX42.', 'ΜΟΝΟ ΠΛΟΗΓΟΣ: Από το ημερολόγιο κλήσεων:\nΗ κλήση ήρθε στις 7:12 μ.μ., 48 λεπτά αργά.\nΤο βαν σου έχει τη βαλβίδα VX42.');
    });
    expectWarning(shared, 'number-shared', /48 .*navigator and critic/);
});

test('terms-unique: weak terms do not count ("Tomorrow", the "000" of "€8,000")', () => {
    const r = lintWith((t) => {
        t.roles.critic.clue = bi('CRITIC ONLY: Tomorrow the kitchen closes.\nThe fine is €8,000.', 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: η κουζίνα κλείνει αύριο.\nτο πρόστιμο είναι 8.000 €.');
    });
    const c = r.stations[0].terms.roles.critic;
    assert.deepEqual([...c.unique].sort(), ['000', '8.000', 'Tomorrow'], 'three terms no other role has');
    assert.deepEqual([...c.junk].sort(), ['000', 'Tomorrow'], 'two of them weak');
    expectError(r, 'terms-unique', /critic's clue yields 1 term .*: 8\.000 /);
});

test('terms-unique: a number counts once, whatever its EN and EL spellings', () => {
    // "13,408" is mined as "13" and the fragment "408", «13.408» whole: one number.
    const one = lintWith((t) => {
        t.roles.critic.clue = bi('CRITIC ONLY: the counter shows 13,408 forms.\nthe file is open.', 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: ο μετρητής δείχνει 13.408 αιτήσεις.\nο φάκελος είναι ανοιχτός.');
    });
    assert.deepEqual(one.stations[0].terms.roles.critic.unique, ['13', '408', '13.408']);
    assert.deepEqual(one.stations[0].terms.roles.critic.counted, [['13', '13.408']]);
    expectError(one, 'terms-unique', /critic's clue yields 1 term .*: 13 = 13\.408 /);
    // Two numbers are two.
    const two = lintWith((t) => {
        t.roles.critic.clue = bi('CRITIC ONLY: the counter shows 13,408 forms.\nthe fee is 46 euros.', 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: ο μετρητής δείχνει 13.408 αιτήσεις.\nτο τέλος είναι 46 ευρώ.');
    });
    assert.deepEqual(two.stations[0].terms.roles.critic.counted, [['13', '13.408'], ['46']]);
    assert.ok(!two.issues.some((i) => i.code === 'terms-unique'));
});

test('terms-unique: tested the grader\'s way, so "12" is not unique beside another clue\'s "7:12"', () => {
    // The navigator's clue holds "7:12 PM"; the critic's "room 12" earns nothing of its own.
    const r = lintWith((t) => {
        t.roles.critic.clue = bi('CRITIC ONLY: the warning named room 12.\nthe second check comes in March.', 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: η σύσταση έγραφε το δωμάτιο 12.\nο δεύτερος έλεγχος έρχεται τον μάρτιο.');
    });
    const c = r.stations[0].terms.roles.critic;
    assert.ok(c.terms.includes('12') && !c.unique.includes('12'), JSON.stringify(c));
    expectError(r, 'terms-unique', /critic's clue yields 1 term .*: March /);
    // The match is the grader's own (js/cases-framework.js hasTerm).
    assert.equal(ctx.hasTerm('12', 'The call came at 7:12 PM.'), true, '"12" is earned from "7:12"');
    assert.equal(ctx.hasTerm('all', 'overall'), false, 'whole tokens only');
    assert.equal(ctx.hasTerm('TES12', 'the tes12 valve'), true, 'case-insensitive');
});

// ── facts ──────────────────────────────────────────────────────────────────

test('facts-keep: a kept fact must stand in its home field', () => {
    const r = lintWith((t) => { t.station = bi('Saturday night at the taverna. The cold room has stopped cooling. Your team must choose: repair now, or wait.', t.station.el); });
    expectError(r, 'facts-keep', /"Taverna Kyma" is not in its home field station/);
});

test('facts-keep: and nowhere else on the same student\'s page', () => {
    const r = lintWith((t) => { t.roles.navigator.keyDetail = bi('The call at 7:12 PM was the third tonight.', 'Η κλήση στις 7:12 ήταν η τρίτη απόψε.'); });
    expectError(r, 'facts-keep', /also in navigator\.keyDetail/);
});

test('facts-gone: a scene-only or dropped fact must leave every text of the station', () => {
    const scene = lintWith((t) => { t.roles.critic.scene = bi('The gauge shows 0.5 bar.', 'Το μανόμετρο δείχνει 0,5 bar.'); });
    expectError(scene, 'facts-gone', /scene-only token "0\.5 bar" is still in critic\.scene/);
    const dropped = lintWith((t) => { t.roles.narrator.scene = bi('Your technician races across town.', t.roles.narrator.scene.el); });
    expectError(dropped, 'facts-gone', /dropped token "across town"/);
});

test('fact tokens match on word boundaries, word starts with *, and numbers with units as one', () => {
    assert.equal(tokenFound(ctx, 'Σάββατο', 'Σάββατο βράδυ στην Ταβέρνα.'), true);
    assert.equal(tokenFound(ctx, 'σαββατο', 'ΣΑΒΒΑΤΟ βράδυ'), true, 'case and accents do not matter');
    assert.equal(tokenFound(ctx, 'Σάββατο', 'Το Σαββατοκύριακο είναι κλειστά.'), false, '«Σάββατο» is not in «Σαββατοκύριακο»');
    assert.equal(tokenFound(ctx, 'Σαββάτ*', 'το βράδυ του Σαββάτου'), true, 'a token ending in * matches a word start');
    assert.equal(tokenFound(ctx, '5 bar', 'The gauge reads 0.5 bar.'), false, 'a number keeps its digits whole');
    assert.equal(tokenFound(ctx, '5 bar', 'The gauge reads 15 bar.'), false);
    assert.equal(tokenFound(ctx, '0.5 bar', 'The gauge reads 0.5bar.'), true, 'with or without the space before the unit');
    assert.equal(tokenFound(ctx, '45 km', 'It is 145 km away.'), false);
    assert.equal(tokenFound(ctx, '45 km', 'It is 45 kmh.'), false);
    assert.equal(tokenFound(ctx, '45 km', 'It is 45 km away.'), true);
    assert.equal(tokenFound(ctx, 'TES-12', 'a TES-125 valve'), false);
    assert.equal(tokenFound(ctx, 'TES-12', 'a TES-12 valve'), true);
    assert.equal(tokenFound(ctx, '7:12', 'at 17:12'), false);
    // In a ledger: a dropped «Σάββατο» does not fire on «Σαββατοκύριακο».
    const facts = clone(FACTS);
    facts.stations['fixture-loc'].facts.push({ id: 'X2', statement: 'Saturday', status: 'dropped', tokens: { en: ['Saturday'], el: ['Σάββατο'] } });
    const r = lintWith((t) => {
        t.station = bi('Weekend night at Taverna Kyma. The cold room has stopped cooling. Your team must choose: repair now, or wait.',
            'Σαββατοκύριακο στην Ταβέρνα Κύμα. Ο ψυκτικός θάλαμος σταμάτησε να ψύχει. Η ομάδα σου πρέπει να διαλέξει: επισκευή τώρα ή αναμονή.');
        t.introduction = bi('A weekend, 7:30 PM. The taverna calls: the cold room is not cooling.',
            'Σαββατοκύριακο, 7:30 μ.μ. Η ταβέρνα τηλεφωνεί: ο θάλαμος δεν ψύχει.');
    }, { facts });
    assert.ok(!r.issues.some((i) => i.code === 'facts-gone'), JSON.stringify(r.issues.filter((i) => i.code === 'facts-gone')));
});

test('facts-shape: a malformed ledger is an error', () => {
    const bad = clone(FACTS);
    bad.stations['fixture-loc'].facts.push({ id: 'F2', status: 'maybe', tokens: {} });
    const r = lintWith(null, { facts: bad });
    expectError(r, 'facts-shape', /duplicate fact id|unknown status/);
});

// ── answerability ──────────────────────────────────────────────────────────

test('answerability: an answer only a text held, now held by none, is an error', () => {
    const ok = lintWith(null);
    assert.ok(!ok.issues.some((i) => i.code === 'answerability'));
    const r = lintWith((t) => { t.roles.recorder.clue = bi('RECORDER ONLY: The correct valve is in the warehouse.\nA courier can bring it by 22:00 from Kos.', 'ΜΟΝΟ ΚΑΤΑΓΡΑΦΕΑΣ: Η σωστή βαλβίδα είναι στην αποθήκη.\nΈνας κούριερ μπορεί να τη φέρει έως τις 22:00 από την Κω.'); });
    expectError(r, 'answerability', /TES12/);
});

test('answerability: the baseline records where each answer is found', () => {
    const rec = answerabilityOf(ctx, BASE, 'fixture');
    const a = rec.answers['fixture-01#0:high[0]'];
    assert.ok(a, 'the non-null answer is recorded');
    assert.equal(a.label, 'Correct valve');
    assert.deepEqual(a.fixed, []);
    assert.deepEqual(a.texts, ['fixture-01#0:content.roleExclusiveInfo.recorder']);
    assert.equal(rec.answers['fixture-01#0:high[1]'], undefined, 'an open blank (null) is not');
    assert.deepEqual(rec.summary, { answers: 1, findable: 1, fixed: 0, textsOnly: 1, nowhere: 0 });
    // The same check against the saved record (the file the brief keeps).
    const texts = goodTexts();
    texts.roles.recorder.clue = bi('RECORDER ONLY: The valve is in the warehouse.\nA courier comes by 22:00.', texts.roles.recorder.clue.el.replace('TES12', 'αυτή'));
    const sc = applyTexts(baseScenario(), texts);
    const r = lintCandidate(ctx, BASE, dataOf(sc), { answerability: rec });
    expectError(r, 'answerability', /fixture-01#0:high\[0\]/);
});

test('answerability: a currency stands on either side of its number ("€46", "46 €")', () => {
    const euro = { num: { value: 46 }, unit: '€' };
    for (const text of ['The €46 dinner on her bill.', 'Το δείπνο των 46 € στον λογαριασμό.', 'A refund of € 46.', 'The €46.00 dinner.', 'Το δείπνο των €46,00.', 'Get 46€ back.']) {
        assert.ok(findAnswer(ctx, euro, text), text);
    }
    for (const text of ['The 46 guests.', 'The €460 bill.', 'The €4.60 tip.']) {
        assert.equal(findAnswer(ctx, euro, text), null, text);
    }
    // Any other unit stands after the number only.
    const bar = { num: { value: 22, tol: 1 }, unit: 'bar' };
    assert.ok(findAnswer(ctx, bar, 'It reads 22 bar.'));
    assert.equal(findAnswer(ctx, bar, 'The bar 22 sign.'), null);
});

// ── catalogue mode ─────────────────────────────────────────────────────────

test('catalogue mode runs the per-text checks over every station, with no base', () => {
    const good = lintCatalogue(ctx, dataOf(applyTexts(baseScenario(), goodTexts())));
    assert.equal(good.errors, 0, JSON.stringify(good.issues.filter((i) => i.sev === 'E').map((i) => i.code + ' ' + i.msg)));
    const old = lintCatalogue(ctx, BASE);
    for (const code of ['budget-field', 'screen-control', 'kit-deAR', 'kit-job', 'clue-lines']) {
        assert.ok(old.issues.some((i) => i.code === code), `the long base texts fail ${code}`);
    }
    assert.equal(old.stations.length, 1, 'a scenario in two subjects is one station');
});

test('the count.mjs cross-check counts as tools/count.mjs does', () => {
    const data = dataOf(applyTexts(baseScenario(), goodTexts()));
    const c = countAverages(ctx, data, 'en');
    // tourism's copy of a week0-* id is skipped by count.mjs; this fixture id is
    // not week0-*, so both subject copies count: 8 role-stations.
    assert.equal(c.roleStations, 8);
    const t = goodTexts();
    const tok = (s) => (String(s).trim().match(/\S+/g) || []).length;
    const loc = baseScenario().locations[0];
    const shared = tok(t.station.en) + tok('expansion valve') + tok(loc.content.vocabulary[0].definition.en);
    const own = (r) => tok(t.roles[r].job.en) + tok(t.roles[r].clue.en) + tok(t.roles[r].timeframe.en) + tok(t.roles[r].witness.en)
        + tok('focused') + 2 + tok(t.roles[r].scene.en) + tok(t.roles[r].keyDetail.en);
    const roles = ['navigator', 'narrator', 'recorder', 'critic'];
    const avgOwn = roles.reduce((a, r) => a + shared + own(r), 0) / 4;
    assert.equal(c.own, Math.round(avgOwn));
});

// ── the command line ───────────────────────────────────────────────────────

test('exit 2 when a --scenario names no scenario of the data: a mistyped id must not pass', () => {
    const dir = mkdtempSync(join(tmpdir(), 'prescene-cli-'));
    const file = (name, data) => {
        const f = join(dir, name);
        writeFileSync(f, 'const SCENARIOS_DATA = ' + JSON.stringify(data, null, 1) + ';\n');
        return f;
    };
    const base = file('base.js', BASE);
    const cand = file('cand.js', dataOf(applyTexts(baseScenario(), goodTexts())));
    const quiet = (argv) => {
        const { log, error } = console;
        console.log = () => {};
        console.error = () => {};
        try { return main(argv); } finally { console.log = log; console.error = error; }
    };
    try {
        assert.equal(quiet(['--candidate', cand, '--base', base, '--scenario', 'fixture-1']), 2, 'candidate mode');
        assert.equal(quiet(['--catalogue', '--data', cand, '--scenario', 'fixture-1']), 2, 'catalogue mode');
        assert.equal(quiet(['--candidate', cand, '--base', base, '--scenario', 'fixture-01', '--scenario', 'nope']), 2, 'every id must name a scenario');
        assert.equal(quiet(['--candidate', cand, '--base', base, '--scenario', 'fixture-01']), 0, 'the right id is checked, and the good candidate passes');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// ── helpers ────────────────────────────────────────────────────────────────

test('words, sentences and numbers', () => {
    assert.equal(wordCount('The call came at 7:12 PM — late.'), 7, 'a dash is not a word');
    assert.deepEqual(sentenceLengths('Mr. Harrington arrived at 23:15. It is 0.5 bar e.g. low.\nA second line', 'en'), [5, 6, 3]);
    assert.deepEqual(sentenceLengths('Φτάνεις στις 7:30 μ.μ. και βλέπεις. Τι κάνεις; Αποφάσισε.', 'el'), [6, 2, 1]);
    // A time abbreviation ends a sentence only before a capital, in both languages.
    assert.deepEqual(sentenceLengths('Η κλήση ήρθε στις 7:12 μ.μ. Είσαι ο μόνος τεχνικός.', 'el'), [6, 4], '«μ.μ.» before a capital ends it');
    assert.deepEqual(sentenceLengths('Ήρθε στις 8 π.μ. και έφυγε νωρίς.', 'el'), [7], '«π.μ.» before a lowercase word does not');
    assert.deepEqual(sentenceLengths('It came at 7 p.m. and left. Then it rained.', 'en'), [7, 3]);
    assert.deepEqual(sentenceLengths('We met at 9 a.m. The owner was late.', 'en'), [5, 4]);
    assert.deepEqual(sentenceLengths('The call came at 7:12 PM. You are alone.', 'en'), [6, 3]);
    assert.deepEqual(sentenceLengths('Κλείνει στις 9 μ.μ.\nΑνοίγει τη Δευτέρα.', 'el'), [4, 3], 'and at the end of a line');
    assert.deepEqual(numberTokens('€3,000 at 7:30, then 0.5 bar'), ['3000', '730', '05']);
    assert.equal(budgetFor('clue', 'en'), 32);
    assert.equal(budgetFor('clue', 'el'), 35);
    assert.equal(budgetFor('witness', 'el'), 11);
    assert.equal(budgetFor('option', 'el'), 17);
});

test('compareData names the address of every change, and the scenario once per subject', () => {
    const sc = applyTexts(baseScenario(), goodTexts());
    const cmp = compareData(BASE, dataOf(sc));
    assert.deepEqual([...cmp.changed.keys()], ['fixture-01#0']);
    const addrs = [...cmp.changed.get('fixture-01#0')].sort();
    assert.ok(addrs.includes('fixture-01#0:content.scenario'));
    assert.ok(addrs.includes('fixture-01#0:keyInformation'));
    assert.ok(addrs.includes('fixture-01#0:content.roleExclusiveInfo.navigator'));
    assert.ok(addrs.includes('fixture-01#0:content.narrativePerspectives.critic.keyDetail'));
    assert.equal(cmp.issues.length, 0);
    assert.equal(stationsOf(dataOf(sc)).length, 1);
});

// ── the pieces lifted from the app ─────────────────────────────────────────

test('the brace matcher skips strings, templates, comments and regex literals', () => {
    const src = 'function f(a) { const s = "}{"; const t = `x${ {a: 1}.a }}`; // } here\n /* { */ const r = /[}{"\']+$/; return a / 2; }';
    const open = src.indexOf('{');
    assert.equal(matchBracket(src, open), src.length - 1);
    const lifted = liftMethod('class A {\n    m(x) {\n        return x.replace(/["\'}]+$/, \'\');\n    }\n}', 'm');
    assert.equal(lifted.params, 'x');
    assert.equal(new Function(lifted.params, lifted.body)('ab"}'), 'ab');
    assert.equal(skipRegex('/a[/]b/gi;', 0), 9, 'a slash inside a class does not end the literal; the flags belong to it');
});

/** app.js loaded whole in a bare sandbox (as scenario-grading-data.test.mjs loads it), once. */
let appSandbox = null;
function appWhole() {
    if (appSandbox) return appSandbox;
    const storage = { getItem() { return null; }, setItem() {}, removeItem() {} };
    const document = { readyState: 'loading', addEventListener() {}, getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; }, body: {}, documentElement: {} };
    const window = { document, addEventListener() {}, dispatchEvent() {}, localStorage: storage, location: { search: '' }, navigator: { userAgent: 'node' } };
    window.window = window;
    const vctx = vm.createContext({
        console: { log() {}, warn() {}, error() {} }, window, document, localStorage: storage, sessionStorage: storage,
        navigator: window.navigator, location: window.location, setTimeout, clearTimeout, setInterval, clearInterval,
        alert() {}, URLSearchParams, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    });
    vm.runInContext(readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8'), vctx, { filename: 'app.js' });
    appSandbox = vctx;
    return vctx;
}

test('the grading terms lifted from app.js are the ones app.js loaded whole computes, at every location', () => {
    const app = vm.runInContext('Object.create(MARSVETApp.prototype)', appWhole());
    const data = parseScenariosData(readFileSync(resolve(repo, 'ar-app', 'scenarios-data.js'), 'utf8'));
    let n = 0;
    for (const st of stationsOf(data)) {
        const whole = JSON.stringify(app.extractRequiredInfoElements(st.loc));
        const lifted = JSON.stringify(ctx.extractor.extractRequiredInfoElements(st.loc));
        assert.equal(lifted, whole, st.key);
        n++;
    }
    assert.ok(n >= 20, `checked ${n} locations`);
});

test('the kit\'s deAR and task split come from hub.html and behave as the kit does', () => {
    assert.equal(ctx.kit.deAR('Use AR view to confirm the failure.'), 'Use the printed scene to confirm the failure.');
    assert.equal(ctx.kit.deAR('Χρησιμοποιήστε την προβολή AR.'), 'Χρησιμοποιήστε την τυπωμένη σκηνή.');
    assert.deepEqual(ctx.kit.taskItems('1. Check the valve. 2. Ask the owner.'), ['Check the valve.', 'Ask the owner.']);
    assert.deepEqual(ctx.kit.taskItems('Give each option two minutes.'), ['Give each option two minutes.']);
    // Updated 3 Dec 2026 with the slips on js/brief-model.js (PR-D): the A4
    // slip takes a job's steps from the model's jobSteps, as the AR card does
    // (tests/unit/paper-slip-brief-parity.test.mjs), so the kit's own split is
    // left in the A3 mat's role boxes (quadHtml), and that is the one read.
    assert.deepEqual(ctx.kit.receivers.sort(), ['stepsRaw'], 'the A3 quadrant\'s split is read');
});

test('the copy rules are tests/audit-copy.mjs\'s own, and the Greek plural pattern is the voice test\'s', () => {
    const ids = ctx.copyRules.map((r) => r.id);
    for (const id of ['backend-name', 'hype', 'no-markers', 'demonstrative']) assert.ok(ids.includes(id), id);
    assert.deepEqual(ctx.greek.pluralWords('Πατήστε εδώ, ούτε εκεί, και γράψε.'), ['Πατήστε']);
});
