/**
 * The key lists in firestore.rules for `sessions` and `conditions` are their writers'
 * keys, and the writer behaviour the rules depend on is in place.
 *
 * isValidSession() and the conditions rule enumerate their keys (hasOnly), so a document cannot carry ~1 MiB under keys no
 * rule names. An enumerated key list is exactly what makes every write fail when a field is added without it (the reason
 * events stay unlisted; see tests/unit/team-stuck-event-join.test.mjs). So the lists are pinned to the code: a field added to
 * la-module.js sessionData, its heartbeat, firebase-service.js saveSession or condition-system.js fails here, in CI, before a
 * rules deploy can refuse it in a classroom. Also pinned:
 *   - la-module.js keeps scaffoldingIntensityDelivered under the rule's cap;
 *   - index.html signs a signed-out student in before filing a help request (the rule needs a signed-in caller);
 *   - the questionnaire and paper-survey pages sign in before they write, and their collections' rules require a signed-in
 *     caller (case 5: neither create nor the questionnaire update may omit request.auth).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const RULES = read('firestore.rules');
const LA = read('ar-app/analytics/la-module.js');
const FS = read('ar-app/analytics/firebase-service.js');
const CS = read('ar-app/js/condition-system.js');
const APP = appSource();

function fnBody(src, signature) {
    const at = src.indexOf(signature);
    assert.notEqual(at, -1, `${signature} moved`);
    return src.slice(at, src.indexOf('\n    }', at));
}
function hasOnlyIn(text) {
    const m = text.match(/hasOnly\(\[([\s\S]*?)\]\)/);
    assert.ok(m, 'no hasOnly list');
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}
/** Keys of the object literal that starts at `start` (top level only). */
function literalKeys(src, start) {
    const at = src.indexOf(start);
    assert.notEqual(at, -1, `${start} moved`);
    let i = src.indexOf('{', at) + 1, depth = 1;
    const keys = [];
    let line = '';
    for (; depth > 0 && i < src.length; i++) {
        const ch = src[i];
        if (ch === '{' || ch === '(' || ch === '[') depth++;
        else if (ch === '}' || ch === ')' || ch === ']') depth--;
        if (ch === '\n') {
            const m = depth === 1 && line.match(/^\s*([A-Za-z_]+):/);
            if (m) keys.push(m[1]);
            line = '';
        } else if (depth === 1 || (depth === 2 && line === '' )) line += ch;
        else line += ch;
    }
    return keys;
}

test('every key a session writer sends is in the sessions key list', () => {
    const allowed = hasOnlyIn(fnBody(RULES, 'function isValidSession() {'));
    const sent = new Set(literalKeys(LA, 'this.sessionData = {'));
    assert.ok(sent.has('participantId') && sent.has('scaffoldingIntensityDelivered'), 'the literal was read');
    // The heartbeat's live fields and timestamp.
    for (const m of fnBody(LA, '_liveProgressFields() {').matchAll(/out\.([A-Za-z_]+)\s*=/g)) sent.add(m[1]);
    for (const m of fnBody(LA, '_persistSessionDoc() {').matchAll(/this\.sessionData\.([A-Za-z_]+)\s*=/g)) sent.add(m[1]);
    // Every later assignment onto sessionData anywhere in the module.
    for (const m of LA.matchAll(/this\.sessionData\.([A-Za-z_]+)\s*=[^=]/g)) sent.add(m[1]);
    // A localStorage replay may carry the truncation stamp.
    assert.match(LA, /_truncated: true/); sent.add('_truncated');
    // firebase-service.js saveSession adds its stamps.
    const save = fnBody(FS, 'async saveSession(sessionData, opts = {}) {');
    for (const k of ['teacherUid', 'userId', 'savedAt']) { assert.match(save, new RegExp(`${k}:`)); sent.add(k); }
    // condition-system.js merges its three.
    const cs = CS.slice(CS.indexOf("collection('sessions').doc(conditionData.sessionId).set({"));
    for (const k of literalKeys(cs, "set({")) sent.add(k);
    const missing = [...sent].filter((k) => !allowed.includes(k));
    assert.deepEqual(missing, [], `sessions rule would refuse: ${missing.join(', ')}`);
});

test('every key condition-system.js sends is in the conditions key list', () => {
    const block = RULES.slice(RULES.indexOf('match /conditions/{conditionId} {'));
    const allowed = hasOnlyIn(block.slice(0, block.indexOf('\n    }')));
    const sent = new Set(literalKeys(CS, 'const conditionData = {').filter((k) => k !== '..'));
    sent.add('timestamp');   // add({...conditionData, timestamp: serverTimestamp()})
    // ...metadata: the keys every setCondition() caller passes.
    for (const m of APP.matchAll(/ConditionSystem\.setCondition\([^,]+,\s*\{([^}]*)\}/g)) {
        for (const k of m[1].matchAll(/([A-Za-z_]+)\s*:/g)) sent.add(k[1]);
    }
    assert.ok(sent.has('specialization') && sent.has('setBy'), 'the callers were read');
    const missing = [...sent].filter((k) => !allowed.includes(k));
    assert.deepEqual(missing, [], `conditions rule would refuse: ${missing.join(', ')}`);
});

test('the session keeps its scaffolding list under the rule\'s cap', () => {
    const cap = Number(fnBody(RULES, 'function isValidSession() {')
        .match(/scaffoldingIntensityDelivered\.size\(\) <= (\d+)/)[1]);
    const keep = Number(fnBody(LA, 'trackScaffoldingIntensityDelivered(').match(/list\.length > (\d+)/)[1]);
    assert.ok(keep < cap, `the client keeps ${keep}, the rule allows ${cap}`);
});

test('a signed-out student is signed in before the help request is filed', () => {
    const idx = read('ar-app/index.html');
    const fn = idx.slice(idx.indexOf('window.studentRequestHelp = async function'));
    const signIn = fn.indexOf('window.app._ensureAuth()');
    const write = fn.indexOf("db.collection('help-requests').add(doc)");
    assert.ok(signIn !== -1 && write !== -1 && signIn < write, 'sign in, then write');
    const rule = RULES.slice(RULES.indexOf('match /help-requests/{requestId} {'));
    assert.match(rule.slice(0, rule.indexOf('\n    }')), /allow create: if request\.auth != null &&/);
});

test('the questionnaire and paper-survey pages sign in anonymously, and their rules require it', () => {
    // Step one (js/kiosk-auth.js): both pages sign in before writing. Step
    // two, now that those pages are live, is the rule requiring it: the
    // micro-survey create and the questionnaire create and update need a
    // signed-in caller. A page that stopped signing in would lose every write.
    for (const page of ['ar-app/research-questionnaire.html', 'ar-app/paper-survey.html']) {
        assert.match(read(page), /firebase-auth-compat\.js/, `${page} loads the auth SDK`);
        assert.match(read(page), /js\/kiosk-auth\.js/, `${page} signs in`);
    }
    const block = (coll) => {
        const b = RULES.slice(RULES.indexOf(`match /${coll} {`));
        return b.slice(0, b.indexOf('\n    }'));
    };
    assert.match(block('paper_micro_surveys/{surveyId}'), /allow create: if request\.auth != null &&/);
    const quest = block('questionnaires/{responseId}');
    assert.match(quest, /allow create: if request\.auth != null && isValidQuestionnaire\(\);/);
    assert.match(quest, /allow update: if request\.auth != null && request\.resource\.data == resource\.data;/);
});
