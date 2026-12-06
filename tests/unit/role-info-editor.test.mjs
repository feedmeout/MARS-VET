/**
 * The Collaboration tab overwrote the authored Greek, and could not delete.
 *
 * The scenario editor's Collaboration panel shows ONE single-language box per
 * role, filled from the English half of the bilingual role brief. Saving ran
 * every box back through `saveCurrentRoleInfoToMemory()`, which rebuilt the
 * pair with the English text in BOTH halves — so a teacher who opened a
 * built-in scenario and pressed Save Changes, touching nothing, replaced the
 * authored Greek brief with English. The canonical catalogue carries 28 of
 * the bilingual briefs and their Greek is real teaching material
 * ("ΜΟΝΟ ΑΦΗΓΗΤΗΣ: Το σύνθημα του Υπουργείου…"), so the loss landed on the
 * Greek student in the narrator role, silently, on a language-learning app.
 *
 * The same defect was already fixed twice in hub.html — for name/description
 * (see the field-scoped merge in saveScenarioToFirebase) and for the
 * decision questions. The role-info path was the one that still had it.
 *
 * Second defect, same four lines: every write was guarded by truthiness, so
 * emptying a box saved nothing at all — the previous brief persisted to
 * Firestore and reloaded into the form, while the status line reported
 * "Saved! Your own classes will see your changes". A teacher could not delete
 * a role's exclusive information.
 *
 * Deleting on an empty box is only safe because a box that is NOT IN THE DOM
 * is now distinguished from a box that is empty (the old code collapsed both
 * to ''), and because the loader's only fallback source,
 * collaboration.roleInfoByLocation, is read at one line and written nowhere in
 * the repo — nothing resurrects a cleared brief.
 *
 * Omitting `el` rather than writing an empty one is deliberate: the student
 * resolver is `obj[lang] || obj.en || ''` (ar-app/app.js), so an absent and an
 * empty Greek half read identically, and claiming a translation slot that was
 * never authored would be a lie in the data.
 *
 * The tests are BEHAVIOURAL: the real function is lifted out of hub.html and
 * run against a fake DOM, because the recurring trap on the project is a
 * regex that matches the explanatory comment rather than the code.
 *
 * Fails against the unmodified tree: 4 of 6
 * (cases 4 and 5 are the guards that make the deletion safe; they pass either way)
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const HUB = read('ar-app/hub.html');
const APP = read('ar-app/app.js');

/** Pull one `function name(...) { ... }` out of a source file by brace matching. */
function extractFunction(src, name) {
    const at = src.indexOf(`function ${name}(`);
    assert.notEqual(at, -1, `function ${name} must exist`);
    const open = src.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
            depth--;
            if (depth === 0) return src.slice(at, i + 1);
        }
    }
    throw new Error(`unbalanced braces in ${name}`);
}

const GREEK = 'ΜΟΝΟ ΑΦΗΓΗΤΗΣ: Το σύνθημα του Υπουργείου';

/**
 * Run the real saveCurrentRoleInfoToMemory against a fake DOM.
 * `boxes` maps each role to the textarea's value, or to null for "the box is
 * not in the document at all" — a distinction the defect ignored.
 */
function runSave(boxes, roleExclusiveInfo) {
    const els = {};
    for (const [role, value] of Object.entries(boxes)) {
        els[`edit-collab-${role}`] = value === null ? null : { value };
    }
    const ctx = {
        currentRoleInfoLocationIndex: 0,
        currentEditScenario: { locations: [{ content: { roleExclusiveInfo } }] },
        document: {
            getElementById: (id) => (Object.prototype.hasOwnProperty.call(els, id) ? els[id] : null)
        }
    };
    vm.createContext(ctx);
    vm.runInContext(extractFunction(HUB, 'saveCurrentRoleInfoToMemory'), ctx);
    vm.runInContext('saveCurrentRoleInfoToMemory()', ctx);
    return ctx.currentEditScenario.locations[0].content.roleExclusiveInfo;
}

const allBoxes = (over = {}) => ({
    navigator: '', narrator: '', recorder: '', critic: '', ...over
});

// ---------------------------------------------------------------------------
// The Greek must survive
// ---------------------------------------------------------------------------

test('case 1: an English edit does not overwrite the authored Greek brief', () => {
    const info = runSave(
        allBoxes({ navigator: 'Inspection sequence, revised' }),
        { navigator: { en: 'Inspection sequence', el: GREEK } }
    );
    assert.equal(info.navigator.en, 'Inspection sequence, revised', 'the English edit must commit');
    assert.equal(info.navigator.el, GREEK, 'the authored Greek must survive an English edit');
});

test('case 2: an untouched scenario keeps every authored Greek brief on save', () => {
    // The teacher opens a built-in scenario and presses Save Changes without
    // editing: the boxes hold exactly what the loader put there (the English).
    const info = runSave(
        allBoxes({ navigator: 'Inspection sequence', narrator: 'Ministry slogan' }),
        {
            navigator: { en: 'Inspection sequence', el: GREEK },
            narrator: { en: 'Ministry slogan', el: 'ΜΟΝΟ ΑΦΗΓΗΤΗΣ: σύνθημα' }
        }
    );
    assert.equal(info.navigator.el, GREEK);
    assert.equal(info.narrator.el, 'ΜΟΝΟ ΑΦΗΓΗΤΗΣ: σύνθημα');
});

// ---------------------------------------------------------------------------
// A deletion the teacher asked for must actually happen
// ---------------------------------------------------------------------------

test('case 3: clearing a box deletes that role brief', () => {
    const info = runSave(
        allBoxes({ narrator: 'still here' }),
        { navigator: { en: 'was here', el: GREEK }, narrator: { en: 'still here', el: 'μένει' } }
    );
    assert.ok(!('navigator' in info),
        'an emptied box is a deletion: the old brief must not persist while the editor reports a successful save');
    assert.equal(info.narrator.en, 'still here', 'the other roles are untouched');
});

test('case 4: a box that is not in the document deletes nothing', () => {
    // Case 4 is what makes case 3 safe: the old code could not tell an empty box
    // from an absent one, so deleting on '' would have been data loss.
    const info = runSave(
        { navigator: null, narrator: null, recorder: null, critic: null },
        { navigator: { en: 'keep', el: GREEK } }
    );
    assert.deepEqual(JSON.parse(JSON.stringify(info.navigator)), { en: 'keep', el: GREEK },
        'an absent panel must leave the stored brief exactly as it was');
});

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

test('case 5: a legacy bare-string brief is promoted, not spread into characters', () => {
    const info = runSave(allBoxes({ recorder: 'new text' }), { recorder: 'legacy plain string' });
    const keys = Object.keys(info.recorder);
    assert.deepEqual(keys.filter((k) => /^\d+$/.test(k)), [],
        'spreading a string would index it by character');
    assert.equal(info.recorder.en, 'new text');
});

test('case 6: a brief with no Greek does not gain an empty Greek half', () => {
    // getText() in ar-app/app.js resolves obj[lang] || obj.en || '', so an
    // absent Greek half and an empty one read identically to a student. The
    // data should not claim a translation that was never authored.
    assert.match(APP, /return obj\[this\.currentLanguage\] \|\| obj\.en \|\| '';/,
        'the resolver this decision rests on must still fall back to English');
    const info = runSave(allBoxes({ critic: 'fresh brief' }), {});
    assert.equal(info.critic.en, 'fresh brief');
    assert.equal(info.critic.el, undefined, 'no empty Greek half is invented');
});
