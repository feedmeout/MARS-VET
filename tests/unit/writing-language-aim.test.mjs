/**
 * The task's language aim stays under its first sentence while the template
 * is on screen (MV-X-34).
 *
 * With the full template on screen the task above the form shows its first
 * sentence only (app.js _renderTaskInstruction): the form lists what the task
 * asks for. It does not carry the language the task asks for, so "Use past
 * tense for events that already happened." went with the rest. The owner's
 * decision of 18 December 2026: a one-line language aim stays visible under
 * the first sentence when the template is on screen, the same in every arm,
 * and the printed paper kit carries the same aim. What has to hold, on the
 * real method, the built catalogue and the kit generator's own expressions:
 *   1. with the template on screen the task line is the first sentence, then
 *      the aim on a line of its own, in English and in Greek;
 *   2. without the template the whole instruction stands alone, no aim added;
 *   3. a task without an aim keeps its first sentence alone, as before;
 *   4. every task whose hidden sentences ask for a kind of language carries an
 *      aim, in both languages; an aim that is a sentence of the instruction is
 *      quoted word for word, and no aim repeats the first sentence;
 *   5. the line reads the same in every research condition;
 *   6. the paper kit prints the aim under the task wherever the form prints,
 *      once: an aim that is already a sentence of the printed instruction is
 *      not printed again, and a kit without the form prints none;
 *   7. an instruction a teacher wrote (their own story, or a ready story's
 *      copy with the instruction rewritten) stays whole: their form need not
 *      list the rest, so what they asked for after the first full stop was
 *      nowhere on the student's page. A copy with the instruction untouched
 *      reads as the ready story does.
 *
 * Fails against the unmodified tree: 4 of the first 6 (2 and 3 hold the
 * behaviour that stays); 7 fails with app.js as it was before it.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, hubSource, loadUmd, loadMethod, loadMV } from './source.mjs';
import { liftFunction, liftConstExpression } from '../../scripts/prescene-sources.mjs';

const APP = appSource();
const W = loadUmd(['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']);
const scenario = (sector, id) => W.SCENARIOS_DATA[sector].scenarios.find((s) => s.id === id);

/** The task line #task-instruction shows, from the real method. */
function taskLine(sc, loc, { lang = 'en', template = true, condition = 'AR_ASYMMETRIC', ready } = {}) {
    const els = {
        'task-instruction': { textContent: '' },
        'structured-response': { style: { display: template ? '' : 'none' }, querySelector: () => (template ? {} : null) },
    };
    const document = { getElementById: (id) => els[id] || null };
    const window = { ConditionSystem: { getCondition: () => condition } };
    const render = loadMethod(APP, '_renderTaskInstruction', { document, window });
    const getText = loadMethod(APP, 'getText');
    const app = {
        currentScenario: sc, currentLocationIndex: loc, currentLanguage: lang, getText,
        _writingSupports: { template }, _readyStories: ready,
        _isTeachersInstruction: (full) => loadMethod(APP, '_isTeachersInstruction').call(app, full),
    };
    render.call(app);
    return els['task-instruction'].textContent;
}

const firstSentence = (s) => s.match(/^([\s\S]+?[.!?])(\s|$)/)[1];
const sentences = (s) => s.match(/[^.!?]+[.!?]/g).map((x) => x.trim());

// The tasks whose sentences after the first ask for a kind of language.
const AIMED = [
    ['hvac-refrigeration', 'hvac-refrigeration-01', 1, true],
    ['hvac-refrigeration', 'hvac-refrigeration-02', 0, true],
    ['hvac-refrigeration', 'hvac-refrigeration-02', 1, true],
    ['tourism', 'tourism-x1', 0, false],
    ['tourism', 'tourism-x1', 1, false],
];

test('1. the template on screen: the first sentence, then the aim on a line of its own', () => {
    const sc = scenario('hvac-refrigeration', 'hvac-refrigeration-02');
    assert.equal(taskLine(sc, 0),
        'Document your initial findings at the damage scene.\nUse past tense for events that already happened.');
    assert.equal(taskLine(sc, 0, { lang: 'el' }),
        'Τεκμηριώστε τα αρχικά σας ευρήματα στον χώρο της ζημιάς.\nΧρησιμοποιήστε αόριστο για γεγονότα που έχουν ήδη συμβεί.');
    const x1 = scenario('tourism', 'tourism-x1');
    assert.equal(taskLine(x1, 0), 'Write the hotel\'s public reply to Ms Brennan\'s review.\n'
        + 'Write in a warm, formal register: thank her, apologise and invite her back.');
});

test('2. no template: the whole instruction, with no aim added', () => {
    for (const [sector, id, loc] of AIMED) {
        const sc = scenario(sector, id);
        for (const lang of ['en', 'el']) {
            assert.equal(taskLine(sc, loc, { lang, template: false }), sc.locations[loc].writingTask.instruction[lang].trim(),
                `${id} station ${loc + 1} (${lang})`);
        }
    }
});

test('3. a task without an aim keeps its first sentence alone', () => {
    const sc = scenario('tourism', 'tourism-01');
    assert.equal(sc.locations[0].writingTask.languageAim, undefined, 'the premise');
    assert.equal(taskLine(sc, 0), 'Complete the guest arrival record for tonight\'s VIP check-in.');
});

test('4. each aimed task carries its aim in both languages, quoted where the instruction says it', () => {
    const aimed = [];
    for (const sector of Object.keys(W.SCENARIOS_DATA)) {
        for (const sc of W.SCENARIOS_DATA[sector].scenarios) {
            sc.locations.forEach((l, i) => { if (l.writingTask && l.writingTask.languageAim) aimed.push(`${sc.id}/${i}`); });
        }
    }
    assert.deepEqual(aimed, AIMED.map(([, id, loc]) => `${id}/${loc}`));
    for (const [sector, id, loc, quoted] of AIMED) {
        const task = scenario(sector, id).locations[loc].writingTask;
        for (const lang of ['en', 'el']) {
            const aim = task.languageAim[lang];
            assert.ok(aim && /[.!?]$/.test(aim), `${id}/${loc} ${lang}: one sentence`);
            assert.ok(lang === 'en' ? !/[Ͱ-Ͽ]/.test(aim) : /[Ͱ-Ͽ]/.test(aim), `${id}/${loc}: ${lang} is ${lang}`);
            const instr = task.instruction[lang];
            assert.ok(!aim.includes(firstSentence(instr)), `${id}/${loc} ${lang}: the aim does not repeat the first sentence`);
            if (quoted) {
                assert.ok(sentences(instr).slice(1).includes(aim), `${id}/${loc} ${lang}: a sentence of the instruction`);
            }
        }
    }
});

test('5. the same line in every research condition', () => {
    const sc = scenario('hvac-refrigeration', 'hvac-refrigeration-01');
    const lines = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', null]
        .map((condition) => taskLine(sc, 1, { condition }));
    assert.equal(new Set(lines).size, 1);
    assert.match(lines[0], /\nUse professional but understandable language\.$/);
});

test('6. the paper kit prints the aim under the task, once, wherever the form prints', () => {
    const HUB = hubSource();
    const GEN = liftFunction(HUB, 'generateCaseMats').body;
    const esc = liftFunction(HUB, 'mcV2Escape').text;
    const parts = ['tl', 'deAR', 'together', 'tlx'].map((n) => `const ${n} = ${liftConstExpression(GEN, n)};`).join('\n');
    const kit = new Function('MV', 'cardLang', 'scaffoldLevel', 'location',
        `${esc}\n${parts}
        const task = location.writingTask || {};
        const taskInstruction = tlx(task.instruction);
        const templateText = ${liftConstExpression(GEN, 'templateText')};
        const taskAim = ${liftConstExpression(GEN, 'taskAim')};
        const aimLine = ${liftConstExpression(GEN, 'aimLine')};
        return { taskInstruction, aimLine };`);
    const MV = loadMV();
    const x1 = scenario('tourism', 'tourism-x1');
    const hvac = scenario('hvac-refrigeration', 'hvac-refrigeration-02');
    // The extension's aims are not sentences of its instruction: printed.
    assert.equal(kit(MV, 'en', 'high', x1.locations[1]).aimLine,
        'Report what went wrong in the past tense, and give every action one owner and one deadline.');
    assert.equal(kit(MV, 'el', 'high', x1.locations[0]).aimLine,
        'Γράψτε σε ζεστό, επίσημο ύφος: ευχαριστήστε την, ζητήστε συγγνώμη και προσκαλέστε την να ξανάρθει.');
    // The HVAC aims are printed in the instruction already: once.
    for (const lang of ['en', 'el']) {
        const k = kit(MV, lang, 'high', hvac.locations[0]);
        assert.equal(k.aimLine, '');
        assert.ok(k.taskInstruction.includes(hvac.locations[0].writingTask.languageAim[lang]));
    }
    // Lighter support prints lines, not the form, and no aim, as the app shows none.
    assert.equal(kit(MV, 'en', 'low', x1.locations[1]).aimLine, '');
    // The line sits in the task's paragraph of the report sheet.
    assert.match(GEN, /<p class="cm-task"><b>\$\{L\('step'\)\} 4: \$\{L\('yourTask'\)\}\.<\/b> \$\{taskInstruction\}\$\{aimLine \? `<br>\$\{aimLine\}` : ''\}\$\{inEnglish\}<\/p>/);
});

test('7. an instruction a teacher wrote stays whole beside the form', () => {
    const el = 'Γράψτε αναφορά στον κ. Παπαδόπουλο. Πείτε τι βρήκατε. Γράψτε 60 λέξεις.';
    const ready = new Map([['hvac-refrigeration', W.SCENARIOS_DATA['hvac-refrigeration'].scenarios]]);
    const own = { id: 'custom-1', ownerUid: 't1', locations: [{ writingTask: { instruction: { en: el } } }] };
    assert.equal(taskLine(own, 0, { ready }), el);
    assert.equal(taskLine(own, 0, { ready, lang: 'el' }), el);
    // A ready story in the teacher's copy: rewritten, whole; untouched, as ever.
    const sc = scenario('hvac-refrigeration', 'hvac-refrigeration-02');
    const copy = { ...structuredClone(sc), ownerUid: 't1' };
    assert.equal(taskLine(copy, 0, { ready }), taskLine(sc, 0));
    assert.equal(taskLine(copy, 0, { ready, lang: 'el' }), taskLine(sc, 0, { lang: 'el' }));
    copy.locations[0].writingTask.instruction = { en: 'Write to Mr. Brown. Say what broke.', el };
    copy.locations[0].writingTask.languageAim = undefined;
    assert.equal(taskLine(copy, 0, { ready }), 'Write to Mr. Brown. Say what broke.');
    assert.equal(taskLine(copy, 0, { ready, lang: 'el' }), el);
});
