/**
 * The printed kit asks the AR loupe's judgement and prints no expected
 * finding (owner decision of 3 December 2026, "Yes, match AR"; seam
 * PAPER-KIT-LOUPE).
 *
 * For every built-in scenario, on A4 and A3, in both paper arms and both print
 * languages, the hub's own generator (generateCaseMats, printed through
 * printPhysicalCards; the print window is a stub that keeps what it is given)
 * prints a kit, and the printed sheets are read back:
 *
 *   1. No sheet holds any clue's expectedDiagnosis, in English or Greek.
 *   2. Each role's check page at each station asks exactly the clues that
 *      role sees in the AR arm (js/ar-hotspots.js isVisibleTo, with the paper
 *      arm's condition), in the mat's numbering: in ASYMMETRIC the clues all
 *      roles see and every gated clue the role is among; in SYMMETRIC every
 *      clue.
 *   3. A Greek kit prints the kit's own words on the check pages in Greek:
 *      the headings, the fold line and the labels around the clue's own text;
 *      and what a student copies into the report in English, marked so (the
 *      words, the sentence around the gap, the finished sentence on the
 *      strip; owner decision of 3 Dec 2026, 10:30).
 *   4. PARITY: on every check page, each clue's observed and expected values,
 *      question, calls, meaning, sentence and words, and on its strip the
 *      right call and word, the finished sentence, each wrong call and word
 *      and each `why`, equal the scene config's for the kit's language, in
 *      the card's order (read through js/clue-judgement.js, as the kit reads
 *      it).
 *   5. Layout (b), 3 Dec 2026: a check page per role, one to an A4 sheet and
 *      two to an A3 sheet, in the slips' print run; the evidence slips four
 *      to a sheet, each role's text and no judgement; a symmetric card, the
 *      whole team brief, a page each (two to an A3 sheet).
 *
 * Rewritten on purpose for layout (b) and the 10:30 decision: the judgement
 * moved from the slip to the check page, and a Greek kit's copied text from
 * Greek to English. Updated on 8 December 2026, when main came into the
 * slips: the hub now loads js/option-order.js, so the expected calls and
 * words are read in its fixed order, as the kit prints them.
 *
 * Uses the fake-Firebase fixture so hub.html's auth gate passes; the scenarios
 * are built in, so nothing is seeded. From tests/, against a local server
 * with the Firebase key blanked:
 *   BASE_URL=http://127.0.0.1:<port> npx playwright test e2e/kit-loupe.spec.mjs --project=chromium
 */
import { test, expect } from '../fixtures.mjs';
import { chromium } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { parseScenariosData, repoPaths, loadKitText } from '../../scripts/prescene-sources.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, '..', '..');
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');
const PATHS = repoPaths(REPO);
const KIT = loadKitText(PATHS);
const DATA = parseScenariosData(readFileSync(PATHS.data, 'utf8'));
const CJ = createRequire(import.meta.url)(resolve(REPO, 'ar-app/js/clue-judgement.js'));
// The hub loads js/option-order.js with the scene configs, so the kit prints
// each clue's calls and words in the card's fixed order; the expected values
// are read through the same module (clue-judgement.js finds it as a global).
globalThis.MarsOptionOrder = createRequire(import.meta.url)(resolve(REPO, 'ar-app/js/option-order.js'));
const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

const squash = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const plain = (v) => JSON.parse(JSON.stringify(v));

function loadScenes() {
    const dir = resolve(REPO, 'ar-app/js/ar-scenes');
    const window = {};
    const ctx = vm.createContext({ window });
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) vm.runInContext(readFileSync(join(dir, f), 'utf8'), ctx);
    return window.AR_SCENES;
}
const SCENES = loadScenes();

/** Every built-in scenario once (Week 0 sits in both subjects). */
function builtInScenarios() {
    const seen = new Map();
    for (const sector of Object.keys(DATA)) {
        for (const s of DATA[sector].scenarios || []) if (s && s.id && !seen.has(s.id)) seen.set(s.id, s);
    }
    return [...seen.values()];
}

/** What the card asks about a clue, in the kit's language, as the kit prints it (deAR). */
function expected(scenarioId, locId, hotspotId, lang) {
    const fc = plain(CJ.forClue(scenarioId, locId, hotspotId, lang, SCENES));
    const k = (s) => squash(KIT.deAR(s));
    return {
        obs: k(fc.observed), exp: k(fc.expected), q: k(fc.question),
        opts: fc.options.map((o) => k(o.label)),
        gloss: k(fc.cloze.gloss), pre: k(fc.cloze.pre), post: k(fc.cloze.post),
        words: fc.cloze.words.map((w) => k(w.word)),
        ok: [k(fc.options.find((o) => o.ok).label), k(fc.cloze.answer)],
        wrongOpts: fc.options.filter((o) => !o.ok).map((o) => k(o.label)),
        wrongWords: fc.cloze.words.filter((w) => !w.ok).map((w) => k(w.word)),
        whys: [...fc.options.filter((o) => !o.ok).map((o) => k(o.why)), ...fc.cloze.words.filter((w) => !w.ok).map((w) => k(w.why))],
        sentence: k(fc.cloze.sentence),
    };
}

/** The roles that see a clue in the AR arm under the paper arm's condition (ARHotspots.isVisibleTo). */
const sees = (h, role, mech) => mech === 'SYMMETRIC' || !Array.isArray(h.roleVisibility) || !h.roleVisibility.length
    || h.roleVisibility.indexOf(role) !== -1;

async function openHub(browser, baseURL) {
    const context = await browser.newContext({ viewport: { width: 1380, height: 1000 } });
    await context.route('**/firebase-config.js', (route) => route.fulfill({ contentType: 'application/javascript', body: FAKE_FIREBASE }));
    await context.route('https://www.gstatic.com/firebasejs/**', (route) => route.fulfill({
        contentType: 'application/javascript', body: '/* stubbed by kit-loupe.spec */',
    }));
    const page = await context.newPage();
    await page.goto((baseURL || '') + '/hub.html', { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.generateCaseMats === 'function' && typeof printPhysicalCards === 'function'
        && document.querySelectorAll('#cards-scenario-select option').length > 1);
    await page.evaluate(() => {
        window.gotoTab('content-library');
        window.clSwitchSubtab('instructional-materials');
        window.switchMaterialsTab('cards-section', null);
    });
    return page;
}

/** One printed kit, read back from the print window. */
async function printKit(page, id, lang, paper, mech) {
    return page.evaluate(async ({ id, lang, paper, mech }) => {
        const select = document.getElementById('cards-scenario-select');
        const o = [...select.options].find((x) => { try { const s = JSON.parse(x.value); return s.id === id && !s.printLevel; } catch (e) { return false; } });
        if (!o) return null;
        select.value = o.value;
        document.getElementById('print-lang-select').value = lang;
        await window.generateCaseMats(paper, mech);
        let written = '';
        const realOpen = window.open;
        window.open = () => ({ document: { write: (h) => { written += h; }, close() {} }, print() {}, focus() {} });
        try { printPhysicalCards(); } finally { window.open = realOpen; }
        const doc = new DOMParser().parseFromString(written, 'text/html');
        const t = (el) => (el ? el.textContent : '');
        const ts = (root, sel) => [...root.querySelectorAll(sel)].map(t);
        return {
            sheets: [...doc.querySelectorAll('.cm-sheet')].map((sh) => ({
                kind: sh.getAttribute('data-cm'), part: sh.getAttribute('data-part'), station: sh.getAttribute('data-station'), text: t(sh),
                full: !!sh.querySelector('.cm-slips-grid.cm-slips-full'),
                // The evidence slips: the role's text, and nothing of the judgement.
                slips: [...sh.querySelectorAll('.cm-slip')].map((sl) => ({
                    role: sl.getAttribute('data-role'), judged: sl.querySelectorAll('.cm-clue, .cm-check, .cm-fold').length,
                    text: t(sl).replace(t(sl.querySelector('.cm-sh')), '').trim().length,
                })),
                // The check pages: the judgement of every clue the role sees.
                checks: [...sh.querySelectorAll('.cm-checkpage')].map((sl) => ({
                    role: sl.getAttribute('data-role'),
                    // What a student copies, as printed: its text and its language mark.
                    copied: [...sl.querySelectorAll('.cm-word, .cm-cloze, .cm-check-sentence, .cm-check-word')].map((el) => ({
                        text: el.textContent, lang: el.getAttribute('lang'),
                    })),
                    clues: [...sl.querySelectorAll('.cm-clue')].map((c) => ({
                        id: c.getAttribute('data-clue'), obs: ts(c, '.cm-clue-obs'), exp: ts(c, '.cm-clue-exp'),
                        q: ts(c, '.cm-clue-q'), opts: ts(c, '.cm-clue-opt'), ticks: c.querySelectorAll('.cm-tick').length,
                        gloss: ts(c, '.cm-cloze-gloss'), pre: ts(c, '.cm-cloze-pre'), post: ts(c, '.cm-cloze-post'),
                        gaps: c.querySelectorAll('.cm-gap').length, words: ts(c, '.cm-word'),
                    })),
                    checks: [...sl.querySelectorAll('.cm-check .cm-check-clue')].map((c) => ({
                        id: c.getAttribute('data-clue'), ok: ts(c, '.cm-check-ok'), wrongOpts: ts(c, '.cm-check-opt'),
                        wrongWords: ts(c, '.cm-check-word'), whys: ts(c, '.cm-check-why'), sentence: ts(c, '.cm-check-sentence'),
                    })),
                    fold: !!sl.querySelector('.cm-fold + .cm-check'),
                    // The kit's own words on the page, without the scene config's text in them.
                    chrome: [...sl.querySelectorAll('.cm-clues-h, .cm-fold, .cm-check h5, .cm-clue-see, .cm-clue-means')].map((el) => {
                        const c = el.cloneNode(true);
                        c.querySelectorAll('.cm-clue-obs, .cm-clue-exp, .cm-cloze-gloss, .cm-word').forEach((x) => x.remove());
                        return c.textContent;
                    }),
                })),
            })),
        };
    }, { id, lang, paper, mech });
}

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'a desktop teacher surface, run once');
});

test('every printed kit: no expected finding anywhere, and each check page asks the AR card\'s judgement of every clue its role sees', async ({ baseURL }) => {
    test.setTimeout(600_000);
    const browser = await chromium.launch();
    try {
        const page = await openHub(browser, baseURL);
        let kits = 0, clues = 0;
        for (const scenario of builtInScenarios()) {
            const diagnoses = [];
            for (const loc of scenario.locations) {
                for (const h of ((loc.content || {}).hotspots || [])) {
                    for (const l of ['en', 'el']) {
                        const d = squash(h.expectedDiagnosis && h.expectedDiagnosis[l]);
                        if (d) diagnoses.push({ id: h.id, l, d });
                    }
                }
            }
            expect(diagnoses.length, `${scenario.id}: its findings are authored, so the check has something to find`).toBeGreaterThan(0);
            for (const paper of ['a4', 'a3']) {
                for (const mech of ['ASYMMETRIC', 'SYMMETRIC']) {
                    for (const lang of ['en', 'el']) {
                        const key = `${scenario.id} ${paper} ${mech} ${lang}`;
                        const kit = await printKit(page, scenario.id, lang, paper, mech);
                        expect(kit, `${key}: the scenario is offered in the kit's list`).toBeTruthy();
                        kits++;
                        // 1. No finding on any sheet.
                        for (const sh of kit.sheets) {
                            const text = squash(sh.text);
                            const leaked = diagnoses.filter((x) => text.includes(x.d)).map((x) => `${x.id}/${x.l}`);
                            expect(leaked, `${key}: ${sh.kind} ${sh.station || ''} prints no expected finding`).toEqual([]);
                        }
                        // 2, 3 and 5, station by station and role by role.
                        scenario.locations.forEach((loc, li) => {
                            const st = String(li + 1);
                            const hs = (loc.content || {}).hotspots || [];
                            // 5. The layout: the slips' sheets (the check pages among them,
                            // data-part="checks"), their counts set by the arm and the paper.
                            const slipSheets = kit.sheets.filter((s) => s.kind === 'slips' && s.station === st && !s.part);
                            const checkSheets = kit.sheets.filter((s) => s.kind === 'slips' && s.station === st && s.part === 'checks');
                            const perSlip = mech === 'SYMMETRIC' ? (paper === 'a3' ? 2 : 1) : 4;
                            expect(slipSheets.map((s) => s.slips.length), `${key} station ${st}: slips per sheet`)
                                .toEqual(Array.from({ length: Math.ceil(4 / perSlip) }, () => perSlip));
                            expect(slipSheets.every((s) => s.full === (mech === 'SYMMETRIC')), `${key} station ${st}: a symmetric card takes a page`).toBe(true);
                            const slips = slipSheets.flatMap((s) => s.slips);
                            expect(slips.map((s) => s.role).sort(), `${key} station ${st}: one slip per role`).toEqual(ROLES.slice().sort());
                            expect(slips.filter((s) => s.judged), `${key} station ${st}: no judgement on a slip`).toEqual([]);
                            expect(slips.filter((s) => !s.text), `${key} station ${st}: no empty slip`).toEqual([]);
                            const pages = checkSheets.flatMap((s) => s.checks);
                            const withClues = ROLES.filter((r) => hs.some((h) => sees(h, r, mech)));
                            expect(pages.map((s) => s.role), `${key} station ${st}: a check page per role with a clue to judge`).toEqual(withClues);
                            expect(checkSheets.map((s) => s.checks.length).every((n) => n >= 1 && n <= (paper === 'a3' ? 2 : 1)),
                                `${key} station ${st}: a check page a sheet on A4, two on A3`).toBe(true);
                            for (const slip of pages) {
                                const where = `${key} station ${st} ${slip.role}`;
                                const want = hs.filter((h) => sees(h, slip.role, mech)).map((h) => h.id);
                                expect(slip.clues.map((c) => c.id), `${where}: the clues the role sees, in order`).toEqual(want);
                                expect(slip.checks.map((c) => c.id), `${where}: an answer for each, on the strip`).toEqual(want);
                                expect(slip.fold, `${where}: the strip sits below the fold line`).toBe(true);
                                if (lang === 'el') {
                                    // A Greek page: none of the kit's own words in English (#1064's rule)...
                                    const english = slip.chrome.flatMap((t) => String(t).match(/[A-Za-z]{2,}/g) || []);
                                    expect(english, `${where}: the page's own words are Greek`).toEqual([]);
                                    // ...and what a student copies into the report in English, marked so.
                                    expect(slip.copied.filter((c) => /[Ͱ-Ͽ]/.test(c.text) || c.lang !== 'en').map((c) => c.text),
                                        `${where}: the copied text is English`).toEqual([]);
                                } else {
                                    expect(slip.copied.filter((c) => c.lang), `${where}: an English kit marks nothing`).toEqual([]);
                                }
                                for (const c of slip.clues) {
                                    const e = expected(scenario.id, loc.id, c.id, lang);
                                    const got = {
                                        obs: c.obs.map(squash), exp: c.exp.map(squash), q: c.q.map(squash), opts: c.opts.map(squash),
                                        gloss: c.gloss.map(squash), pre: c.pre.map(squash), post: c.post.map(squash), words: c.words.map(squash),
                                    };
                                    expect(got, `${where} ${c.id}: the question side equals the scene config`).toEqual({
                                        obs: [e.obs], exp: [e.exp], q: [e.q], opts: e.opts,
                                        gloss: [e.gloss], pre: [e.pre], post: [e.post], words: e.words,
                                    });
                                    expect([c.ticks, c.gaps], `${where} ${c.id}: a box per call, one gap`).toEqual([e.opts.length, 1]);
                                    const a = slip.checks.find((x) => x.id === c.id);
                                    expect({
                                        ok: a.ok.map(squash), wrongOpts: a.wrongOpts.map(squash), wrongWords: a.wrongWords.map(squash),
                                        whys: a.whys.map(squash), sentence: a.sentence.map(squash),
                                    }, `${where} ${c.id}: the strip equals the scene config`).toEqual({
                                        ok: e.ok, wrongOpts: e.wrongOpts, wrongWords: e.wrongWords, whys: e.whys, sentence: [e.sentence],
                                    });
                                    clues++;
                                }
                            }
                        });
                    }
                }
            }
        }
        expect(kits, 'every scenario, paper, arm and language').toBeGreaterThanOrEqual(15 * 8);
        expect(clues, 'and every clue on every check page').toBeGreaterThan(1000);
    } finally {
        await browser.close();
    }
});
