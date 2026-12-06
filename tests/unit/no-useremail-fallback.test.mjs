/**
 * The paper micro-survey's identity fallback read a key nothing writes.
 *
 * init() derived currentStudentId from 'marsvet-participant-id', else
 * sessionStorage 'userEmail', else 'anonymous', under the comment "use
 * pseudonymised ID for research data". No file under ar-app/ ever calls
 * sessionStorage.setItem('userEmail', …) — the only 'userEmail' references
 * are legacy event fields the analytics modules READ — and the one page that
 * loads the component (paper-survey.html) always overrides the id through
 * show(stationId, { studentId }). So the branch was dead code presented as
 * a live identity path, and one that implied an e-mail address could be fed
 * to PseudonymisedIds.getStudentPseudoId as an internal id.
 *
 * Fixed by dropping the branch. The participant-id default and the
 * 'anonymous' fallback are unchanged, and show() still supplies the real id.
 *
 * Fails against the unmodified tree: 2 of 5
 * (cases 2-4 pin what was already true and passes either way)
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const PMS = read('ar-app/components/paper-micro-survey.js');

/** The real component booted over a minimal realm. `sessionStorage` optional. */
function boot({ participantId = null, withSessionStorage = true } = {}) {
    const ctx = {
        console: { log() {}, warn() {} },
        localStorage: { getItem: (k) => (k === 'marsvet-participant-id' ? participantId : null) },
        document: {
            documentElement: { lang: 'en' },
            getElementById: () => null,
            createElement: () => ({ style: {} }),
            body: { appendChild() {} },
            head: { appendChild() {} },
            addEventListener() {},
        },
        setTimeout, clearTimeout, module: undefined,
    };
    if (withSessionStorage) ctx.sessionStorage = { getItem: () => null };
    ctx.window = ctx;
    ctx.window.addEventListener = () => {};
    vm.createContext(ctx);
    vm.runInContext(PMS, ctx);
    return ctx.window.PaperMicroSurvey;
}

test('case 1: init() no longer reads sessionStorage for an e-mail', () => {
    const at = PMS.indexOf('\n    init() {');
    assert.notEqual(at, -1);
    const body = PMS.slice(at, PMS.indexOf('\n    t(key) {', at));
    assert.doesNotMatch(body, /sessionStorage/);
    assert.doesNotMatch(PMS, /userEmail/);
});

test('case 2: nothing in the app ever wrote that key', () => {
    // The reason the branch was dead. If a writer ever appears, the identity
    // path needs designing, not restoring.
    const hits = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const p = join(dir, name);
            if (statSync(p).isDirectory()) { if (name !== 'node_modules') walk(p); continue; }
            if (!/\.(js|html)$/.test(name)) continue;
            if (/sessionStorage\.setItem\(\s*['"]userEmail['"]/.test(readFileSync(p, 'utf8'))) hits.push(p);
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(hits, []);
});

test('case 3: the participant-id default still applies', () => {
    assert.equal(boot({ participantId: 'S007' }).currentStudentId, 'S007');
});

test('case 4: and the anonymous fallback still applies', () => {
    assert.equal(boot().currentStudentId, 'anonymous');
});

test('case 5: a page with no sessionStorage at all still boots', () => {
    // Privacy modes can make the accessor throw; the component never needed it.
    const s = boot({ withSessionStorage: false });
    assert.equal(s.currentStudentId, 'anonymous');
});
