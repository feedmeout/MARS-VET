/**
 * "Continue where you left off" names the story, never its id.
 *
 * A teacher's own story reaches the phone some seconds after the page. Until
 * then the line on Team Setup read "Continue where you left off:
 * custom-78799571-d4dd-…" after a reload in the middle of a lesson. It now ends
 * before the colon until the title is there, and names the story after that
 * (app.js _renderResumeBanner, called again once the stories have come).
 *
 * Fails with app.js as it was before the fix: 1 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, loadUmd } from './source.mjs';

const APP = appSource();
const ID = 'custom-78799571-d4dd-428a-82ff-56f389306b7e';
const { map } = loadUmd('ar-app/js/login-i18n.js', {
    localStorage: { getItem: () => null, setItem() {} }, document: { readyState: 'loading', addEventListener() {} },
}).LoginI18n;

/** The line on Team Setup, with the stories the phone holds. */
function line(lang, stories) {
    const parts = { span: {}, button: {} };
    const banner = { style: {}, querySelector: (s) => parts[s] };
    const host = { querySelector: () => null, insertBefore() {}, firstChild: null };
    const scope = {
        document: { querySelector: () => host, getElementById: () => null, createElement: () => banner },
        localStorage: { getItem: () => null }, window: { i18nT: (key) => map[key][lang] },
        SCENARIOS_DATA: { own: { scenarios: stories } },
    };
    const app = {
        currentLanguage: lang, getText: loadMethod(APP, 'getText'),
        _readActiveScenario: () => ({ scenarioId: ID }), _isSessionActive: () => true,
        _scenarioTitleById: loadMethod(APP, '_scenarioTitleById', scope),
    };
    loadMethod(APP, '_renderResumeBanner', scope).call(app);
    return parts.span.textContent;
}

test('before the story has come, the line has no name and no id', () => {
    assert.equal(line('en', []), 'Continue where you left off');
    assert.equal(line('el', []), 'Συνέχισε από εκεί που έμεινες');
});

test('once it is there, the line names it as the teacher wrote it', () => {
    const story = { id: ID, name: { en: 'The panel $& <B2>', el: 'Ο πίνακας' } };
    assert.equal(line('en', [story]), 'Continue where you left off: The panel $& <B2>');
    assert.equal(line('el', [story]), 'Συνέχισε από εκεί που έμεινες: Ο πίνακας');
});
