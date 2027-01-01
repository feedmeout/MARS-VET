/**
 * The station line's dictionary words (app.js _wrapVocabTargets).
 *
 * Each dictionary term in a station's scenario text becomes a tappable
 * .vocab-word span, the longest terms first, once per paragraph. A term is
 * found in the text itself, never in a span already put in: "late check-in"
 * holds "check-in", and so does its span's data-term="late-check-in", so a
 * search of the marked-up string would put a span inside that attribute and
 * the page would show the span's code as text ('check-in" tabindex="0"
 * role="button">late check-in'). Seventeen of the dictionary's slugs hold
 * another term, "formal-complaint" and "refrigerant-charge" among them.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const APP = appSource();
const SPEC = JSON.parse(read('ar-app/js/vocab-spec.json'));
const method = (name) => {
    const i = APP.indexOf('    ' + name + '(');
    assert.ok(i > 0, name + ' is in app.js');
    return APP.slice(i, APP.indexOf('\n    }\n', i) + 6);
};
const ctx = { window: { __vocabSpec: SPEC } };
withMV(vm.createContext(ctx));
vm.runInContext('var window = this.window; var W = { ' + method('_wrapVocabTargets') + ',\n' + method('_escapeHtml') + ' };', ctx);
const wrap = (t) => vm.runInContext('W._wrapVocabTargets(' + JSON.stringify(t) + ')', ctx);

const span = (slug, text) => `<span class="vocab-word" data-term="${slug}" tabindex="0" role="button">${text}</span>`;
const SPAN_OPEN = /<span class="vocab-word" data-term="[a-z0-9-]+" tabindex="0" role="button">/g;
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

test('a term inside a longer one\'s slug stays out of its span: the line shows no code', () => {
    assert.equal(wrap('At the front desk, you prepare a VIP guest\'s late check-in.'),
        'At the front desk, you prepare a ' + span('vip-guest', 'VIP guest') + '&#39;s ' + span('late-check-in', 'late check-in') + '.');
    assert.equal(wrap('At the hotel, a client\'s three-day conference ended in a formal complaint.'),
        'At the hotel, a client&#39;s three-day conference ended in a ' + span('formal-complaint', 'formal complaint') + '.');
});

test('a shorter term takes its next occurrence outside the longer one, in English and in Greek', () => {
    assert.equal(wrap('The condenser coils and the condenser.'),
        'The ' + span('condenser-coils', 'condenser coils') + ' and the ' + span('condenser', 'condenser') + '.');
    assert.equal(wrap('Refrigerant charge, then refrigerant.'),
        span('refrigerant-charge', 'Refrigerant charge') + ', then ' + span('refrigerant', 'refrigerant') + '.');
    assert.equal(wrap('ώρα check-in και check-in'),
        span('check-in-time', 'ώρα check-in') + ' και ' + span('check-in', 'check-in'));
    assert.equal(wrap('The condenser coils.'), 'The ' + span('condenser-coils', 'condenser coils') + '.', 'none when it lies only inside the longer one');
});

test('the text stays text: markup in it is escaped, and each paragraph marks its own terms', () => {
    assert.equal(wrap('A <b>tag</b> & "quotes" in a guest folio.'),
        'A &lt;b&gt;tag&lt;/b&gt; &amp; &quot;quotes&quot; in a ' + span('guest-folio', 'guest folio') + '.');
    assert.equal(wrap('Check-in.\n\nCheck-in again.'), span('check-in', 'Check-in') + '.\n\n' + span('check-in', 'Check-in') + ' again.');
    assert.equal(wrap(''), '');
});

// Fails against the unmodified tree: 1 of 1.
test('on the way back from a station\'s scene the dictionary comes after the page: the line gets its tappable words then', async () => {
    const line = { innerHTML: '' }, order = [];
    const c = vm.createContext({ console, document: { getElementById: (id) => (id === 'scenario-text' ? line : null) },
        fetch: async () => ({ ok: true, json: async () => SPEC }), MarsVocab: { init: () => order.push(line.innerHTML) } });
    c.window = c;
    withMV(c);
    vm.runInContext('app = { ' + ['_loadVocabSpec', '_renderScenarioText', '_wrapVocabTargets', '_escapeHtml'].map(method).join(',\n') + ', getText: (t) => t.en };', c);
    const scenario = { en: 'Outside, the condenser may add to the problem.' };
    const arrive = async () => { c.app._loadVocabSpec(); await new Promise((r) => setTimeout(r, 0)); };
    // No station yet, as at the start of a lesson: nothing is drawn.
    await arrive();
    assert.equal(line.innerHTML, '');
    c.__vocabSpec = undefined;
    Object.assign(c.app, { currentScenario: { locations: [{ content: { scenario: { en: 'Inside.' } } }, { content: { scenario } }] }, currentLocationIndex: 1 });
    c.app._renderScenarioText(scenario);
    assert.equal(line.innerHTML, scenario.en, 'the dictionary is not here yet');
    await arrive();
    const marked = 'Outside, the ' + span('condenser', 'condenser') + ' may add to the problem.';
    assert.equal(line.innerHTML, marked);
    assert.deepEqual(order, ['', marked], 'MarsVocab marks the words a student already knows, so they are there first');
});

test('every station line, in English and in Greek, is its own text with whole spans round its terms', () => {
    const c = { console: { log() {}, warn() {}, error() {} } };
    c.window = c;
    withMV(vm.createContext(c));
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) vm.runInContext(read(f), c, { filename: f });
    let lines = 0, marks = 0;
    for (const sector of Object.values(c.window.SCENARIOS_DATA)) {
        for (const sc of sector.scenarios || []) {
            (sc.locations || []).forEach((loc, i) => {
                const t = loc.content && loc.content.scenario;
                for (const lang of ['en', 'el']) {
                    const text = t && (typeof t === 'string' ? t : t[lang]);
                    if (!text) continue;
                    lines++;
                    const out = wrap(text), at = `${sc.id} station ${i + 1} (${lang})`;
                    assert.doesNotMatch(out, /="[^"]*</, at + ': no markup inside an attribute');
                    assert.equal(out.replace(SPAN_OPEN, '').replace(/<\/span>/g, ''), esc(text), at + ': the text unchanged round the spans');
                    const n = (out.match(SPAN_OPEN) || []).length;
                    assert.equal((out.match(/<\/span>/g) || []).length, n, at + ': every span closed');
                    assert.doesNotMatch(out, /<span[^>]*>[^<]*<span/, at + ': no span inside another');
                    marks += n;
                }
            });
        }
    }
    assert.ok(lines > 50, `${lines} station lines read`);
    assert.ok(marks > 15, `${marks} terms marked`);
});
