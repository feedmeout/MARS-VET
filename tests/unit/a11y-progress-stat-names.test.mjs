/**
 * The three numbers of the student's progress page, as a screen reader says them.
 *
 * loadStudentData copied each label's words into the number's aria-label. It runs before
 * login-i18n.js translates the page, so a Greek page said "2 Scenarios", "396 Words Written"
 * and "17 Impact Score", and a change of language did not reach the copy either.
 *
 * The test runs the page's own loadStudentData on the labels as the page is delivered (English),
 * then writes the labels in each language, as the translation does, and works out the names.
 *
 * Fails against the unmodified tree: 1 of 2 (the second test passes both ways).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoSource, loadFn } from './source.mjs';

const progress = repoSource('ar-app/js/pages/student-progress/progress.js');
const page = repoSource('ar-app/student-progress.html');
const strings = repoSource('ar-app/js/login-i18n.js');
const noop = () => {};
const STATS = ['scenarios', 'words', 'impact'];

/** The label's text in both languages, from the page's own string table. */
const label = (stat, lang) => {
    const row = strings.match(new RegExp(`'progress\\.stat\\.${stat}':\\s*\\{ en: '([^']+)',\\s*el: '([^']+)' \\}`));
    return row[lang === 'en' ? 1 : 2];
};

function element(text = '') {
    const attrs = {};
    return { textContent: text, attrs, setAttribute: (k, v) => { attrs[k] = String(v); } };
}

test('each number is named in the language the page is in, also after a change', async () => {
    const els = {};
    STATS.forEach((s) => {
        els[`stat-${s}`] = element('0');
        els[`stat-${s}-label`] = element(label(s, 'en'));
    });
    const seed = {
        evidence: [{ scenarioId: 's1', wordCount: 396, timestamp: '2026-11-20T08:00:00Z' }],
        grades: [{ storyImpact: 'excellent' }], completedSet: new Set(['s1']), inProgress: []
    };
    const scope = {
        window: { location: { search: '' } }, console: { log: noop, warn: noop, error: noop },
        safeParseStored: (k, fallback) => fallback, localStorage: { getItem: () => null },
        isProgressDemoMode: () => true, buildProgressDemoData: () => seed,
        document: { getElementById: (id) => els[id] || (/^stat-/.test(id) ? null : element()) },
        tProg: (k, fallback) => fallback, escHtml: String, scenarioTitleForId: String, writingLocationCountFor: () => 2,
        loadTeacherStories: noop, signInRestored: noop, setTimeout: noop, sessionQualityFactor: () => 0,
        updateAchievements: noop, updateCompetencies: noop, renderChapters: noop, renderFeedback: noop
    };
    await loadFn(progress, 'loadStudentData', scope)();

    // aria-labelledby wins over aria-label, as in a browser.
    const nameOf = (el) => (el.attrs['aria-labelledby']
        ? el.attrs['aria-labelledby'].split(' ').map((id) => els[id].textContent).join(' ')
        : el.attrs['aria-label']);
    const numbers = { scenarios: '1', words: '396', impact: '10' };
    for (const lang of ['el', 'en', 'el']) {
        STATS.forEach((s) => { els[`stat-${s}-label`].textContent = label(s, lang); });
        STATS.forEach((s) => assert.equal(nameOf(els[`stat-${s}`]), `${numbers[s]} ${label(s, lang)}`));
    }
});

test('the labels the numbers point at are on the page and are translated there', () => {
    STATS.forEach((s) => {
        assert.match(page, new RegExp(`id="stat-${s}"`));
        assert.match(page, new RegExp(`id="stat-${s}-label" data-i18n="progress\\.stat\\.${s}"`));
        assert.notEqual(label(s, 'el'), label(s, 'en'));
    });
});
