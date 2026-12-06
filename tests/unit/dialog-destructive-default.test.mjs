/**
 * A stray Enter confirmed the destructive dialogs.
 *
 * ui-dialogs.js backs every mvConfirm in the app, including "Delete All
 * Teams?", "Delete class?" and the sandbox reset. Two things combined to
 * make Enter destructive:
 *
 *   1. The Enter handler was registered on DOCUMENT and called ok()
 *      regardless of what had focus. A document keydown listener runs before
 *      the browser activates the focused button, so pressing Enter while
 *      CANCEL was focused resolved TRUE — confirming the very thing the user
 *      had moved to Cancel to avoid.
 *
 *   2. The dialog opened with OK focused even when danger:true, putting the
 *      destroying button under any stray Enter or Space.
 *
 * Measured in a browser before the fix: a danger confirm opened with focus on
 * `ok`, and Enter returned true. After: it opens on `cancel`, and Enter
 * returns false. The unchanged paths were measured too — a plain confirm
 * still opens on OK and Enter still returns true, Escape still cancels, and
 * Enter in an mvPrompt input still submits its value.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readFileSync(resolve(repo, 'ar-app', 'js', 'ui-dialogs.js'), 'utf8');

test('Enter does not act while an action button has focus', () => {
    // The heart of it: a focused Cancel must cancel, not confirm.
    assert.match(SRC, /closest\('\.mv-dialog-actions button'\)/,
        'the Enter shortcut must stand aside for a focused action button');
    const handler = SRC.slice(SRC.indexOf('const onKey ='), SRC.indexOf('ov.querySelector(\'[data-act="ok"]\').addEventListener'));
    const guardAt = handler.indexOf('onActionBtn');
    const okAt = handler.lastIndexOf('ok();');
    assert.ok(guardAt !== -1 && okAt !== -1);
    assert.ok(guardAt < okAt, 'the guard has to be checked before ok() is called');
});

test('a destructive dialog opens with Cancel focused', () => {
    assert.match(SRC, /opts\.danger && cb \? cb :/,
        'danger:true must put initial focus on Cancel, not on the destroying button');
});

test('prompts still focus their input, and ordinary dialogs still focus OK', () => {
    // The fix must not move focus for the non-destructive cases.
    const initial = SRC.slice(SRC.indexOf('const initial ='), SRC.indexOf('setTimeout(() => initial'));
    assert.match(initial, /^const initial = input/m, 'a prompt still focuses its input first');
    assert.match(initial, /\[data-act="ok"\]/, 'and everything else still lands on OK');
});

test('Escape still cancels a confirm and a prompt', () => {
    // Escape now also dismisses an ALERT, which previously had no exit
    // of any kind: not Escape, not the backdrop, only an OK button that a
    // tall dialog could push off-screen. So the test can no longer pin the old
    // `isConfirm || isPrompt` condition; it pins the guarantee instead —
    // whatever Escape resolves for a confirm or a prompt, it is the CANCEL
    // value, not the OK one.
    assert.match(SRC, /if \(e\.key === 'Escape'\) \{ fin\(isConfirm \|\| isPrompt \? cancelVal : true\); return; \}/,
        'confirm and prompt cancel; an alert acknowledges');
});

test('and an alert can be dismissed at all', () => {
    // Both of an alert's exits resolve the same value its OK button does —
    // there is no cancel semantics to get wrong, because both buttons mean
    // "I have read it".
    assert.match(SRC, /fin\(isConfirm \|\| isPrompt \? cancelVal : true\)/);
    const backdrop = SRC.slice(SRC.indexOf("ov.addEventListener('click'"));
    assert.match(backdrop.slice(0, 300), /if \(e\.target !== ov\) return;/,
        'still only the backdrop itself, never a click inside the dialog');
    assert.match(backdrop.slice(0, 300), /fin\(isConfirm \|\| isPrompt \? cancelVal : true\)/);
});

test('a prompt cancels to null and a confirm to false', () => {
    // Callers distinguish "cancelled" from "empty string", so the two values
    // must not collapse into one another.
    assert.match(SRC, /const cancelVal = isPrompt \? null : false;/);
});

test('dialog text is still escaped before any newline conversion', () => {
    // The body is built with innerHTML; escaping has to happen first, since
    // team names and free text reach the dialogs.
    assert.match(SRC, /esc\(opts\.message\)\.replace\(\/\\n\/g, '<br>'\)/,
        'escape first, then convert newlines — never the other way round');
});

test('the listener is removed when the dialog closes', () => {
    // It is a document-level listener; leaking one per dialog would make
    // every later Enter press hit a stale handler.
    // The fix widened `fin` to a block (it also restores focus to the opener),
    // so pin the GUARANTEE — the teardown happens inside fin — rather than
    // the one-line formatting it used to have.
    const finAt = SRC.indexOf('const fin = (v) =>');
    assert.notEqual(finAt, -1, 'fin must still exist');
    const finBody = SRC.slice(finAt, finAt + 600);
    assert.match(finBody, /d\.removeEventListener\('keydown', onKey\)/,
        'the document listener must be detached on every close');
    assert.ok(finBody.indexOf('resolve(v)') > finBody.indexOf("removeEventListener('keydown', onKey)"),
        'detach before resolving, so no stale handler outlives the promise');
});
