/**
 * Three hub lines interpolated stored values into innerHTML unescaped.
 *
 *   - Grading tab, metaLineOf: `${loc}` (g.locationIndex + 1) and `${wc}`
 *     (canonical.wordCount) come from a writing_submission event's `data`
 *     map, which the rules do not type, so any student of the class could
 *     add one event whose locationIndex is markup. Events are append-only,
 *     so the payload ran every time the teacher opened Grading.
 *   - Admin tab, PIN status: `updatedBy` of secureSettings/teacherActivation,
 *     which any admin may write, rendered in the designated admin's session.
 *   - Session status box: the class name and scenario id, which another
 *     teacher can supply through a shared legacy class entry.
 *
 * Fixed by keeping numbers numbers (Number.isInteger / a finite, rounded
 * word count) and passing the strings through mcV2Escape. The Grading case
 * lifts metaLineOf from source and runs it on a hostile event.
 *
 * Fails against the unmodified tree: every case (3 of 3).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const HUB = readFileSync(resolve(here, '..', '..', 'ar-app', 'hub.html'), 'utf8');

function liftMetaLineOf() {
    const start = HUB.indexOf('const metaLineOf = (g) => {');
    assert.notEqual(start, -1, 'metaLineOf must still exist');
    const end = HUB.indexOf('\n                };', start);
    assert.notEqual(end, -1);
    const src = HUB.slice(start, end + '\n                };'.length);
    const esc = (v) => String(v == null ? '' : v)
        .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const hubT = (_key, fallback) => fallback;
    // The page names a scenario "Week N · Title" and falls back to the id
    // (hub.html mcScenarioDisplayName): the id is what a hostile value is.
    const mcScenarioDisplayName = (id) => id;
    // eslint-disable-next-line no-new-func
    return new Function('esc', 'hubT', 'mcScenarioDisplayName', `${src}\nreturn metaLineOf;`)(esc, hubT, mcScenarioDisplayName);
}

test('Grading: a hostile locationIndex or wordCount renders as text, never markup', () => {
    const metaLineOf = liftMetaLineOf();
    const line = metaLineOf({
        scenarioId: 'hvac-01',
        locationIndex: '<img src=x onerror=alert(1)>',
        canonical: { wordCount: '<svg onload=alert(2)>' },
    });
    assert.doesNotMatch(line, /[<>]/, line);
    assert.match(line, /Station: Unknown/);
    assert.match(line, /\| 0 words/);
    // And honest values still read as before.
    const ok = metaLineOf({ scenarioId: 'hvac-01', locationIndex: 1, canonical: { wordCount: 212 } });
    assert.match(ok, /Station: 2 \| 212 words/);
    // A scenario id no scenario has comes back as itself, and is escaped.
    const hostile = metaLineOf({ scenarioId: '<img src=x onerror=alert(3)>', locationIndex: 0, canonical: { wordCount: 1 } });
    assert.doesNotMatch(hostile, /[<>]/, hostile);
});

test('Admin: the PIN line escapes updatedBy', () => {
    assert.match(HUB, /const by = doc\.data\(\)\.updatedBy \? ' · ' \+ mcV2Escape\(doc\.data\(\)\.updatedBy\) : '';/);
    assert.doesNotMatch(HUB, /' · ' \+ String\(doc\.data\(\)\.updatedBy\)/);
});

test('Session status: the class name and scenario id are escaped', () => {
    const start = HUB.indexOf('statusContent.innerHTML = `');
    assert.notEqual(start, -1, 'the status template must still exist');
    const template = HUB.slice(start, HUB.indexOf('`;', start));
    // (class="mc-session-name" since 8 Dec 2026: a phone leaves the name to
    // the class's header above it.)
    assert.match(template, /<strong class="mc-session-name" style="font-size: 1\.1rem;">\$\{mcV2Escape\(currentSession\.className\)\}<\/strong>/);
    // The scenario by name ("Week N · Title"), escaped like the id was.
    assert.match(template, /'Scenario:'\)\} \$\{mcV2Escape\(mcScenarioDisplayName\(currentSession\.scenarioId\)\)\} \|/);
    // The live-region line beside it sets textContent, which needs no escaping.
    assert.doesNotMatch(template, /\$\{currentSession\.(className|scenarioId)\}/);
});
