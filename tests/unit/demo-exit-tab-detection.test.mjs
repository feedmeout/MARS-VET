/**
 * The register's way to find a station that went on from the demo's clock, or
 * from before a consent given in the lesson, does not name ordinary stations.
 *
 * It looked for a first phase that starts before its session. The phase log
 * is in whole seconds, rounded down, and the session start is in
 * milliseconds, so every ordinary first station answered to it: six of six in
 * a lesson with two teams.
 *
 * Fails against the unmodified tree: 1 of 1, and again for CONSENT-CLOCKS, which
 * came later with the first wording. Passes with the fix: 1 of 1.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoSource } from './source.mjs';

test('DEMO-EXIT-TAB and CONSENT-CLOCKS allow for the whole seconds of the phase log', () => {
    const clock = repoSource('ar-app/js/phase-timer.js').match(/function nowSec\(\) \{[\s\S]*?\n {4}\}/)[0];
    const sessionStart = 1798158948.591;
    // eslint-disable-next-line no-new-func
    const phaseStart = new Function('Date', `${clock} return nowSec();`)({ now: () => sessionStart * 1000 });
    const early = sessionStart - phaseStart;
    assert.ok(early > 0 && early < 1, 'an ordinary first phase stands up to a second before its session');

    const register = repoSource('ar-app/analytics/export-seams.js');
    for (const id of ['DEMO-EXIT-TAB', 'CONSENT-CLOCKS']) {
        const entry = register.slice(register.indexOf(`id: '${id}'`));
        assert.match(entry.slice(0, entry.indexOf('columns:')), /starts more than a second before its session/, id);
    }
});
