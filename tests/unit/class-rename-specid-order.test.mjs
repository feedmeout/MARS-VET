/**
 * Renaming a class could split it from its own research data.
 *
 * mcSettingsRenameClass migrates three things so a rename is cosmetic: the
 * condition assignment, the pseudonymised classroom mapping, and any active
 * session. The mapping migration carries its own comment — "Without the
 * migration, a rename would orphan all team data for the class" — because
 * teams and events are tagged with the class's C## spec id, not its name.
 *
 * The migration ran in the wrong order.
 *
 * saveClasses stamps any class that has no specId by looking its NAME up in
 * that same mapping, and ALLOCATES a fresh id when the lookup misses:
 *
 *     if (out.specId) return out;
 *     specId = lookupClassroomPseudoId(c.name);        // read-only
 *     if (!specId) specId = getClassroomPseudoId(c.name);   // allocates
 *
 * Running saveClasses first meant the lookup asked for a name the mapping did
 * not know yet. So an unstamped class was stamped with a BRAND NEW id, and
 * the migration then pointed the new name back at the OLD id — leaving the
 * class record on one id while its teams and events sat on another. That is
 * the orphaning the migration exists to prevent, arrived at through the
 * migration itself, plus a burnt counter value.
 *
 * Only classes lacking a stamped specId were exposed: saveClasses stamps on
 * every save, so a class created through the modal is stamped immediately.
 * A class persisted before the stamping existed and never re-saved is not.
 *
 * The fix is ordering only — migrate the mapping, then rename and save, so
 * the lookup finds the old id and stamps that.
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
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

const RENAME = (() => {
    const at = HUB.indexOf('function mcSettingsRenameClass()');
    assert.notEqual(at, -1, 'mcSettingsRenameClass not found — renamed?');
    return HUB.slice(at, at + 5000);
})();

test('the mapping migration runs BEFORE the class is saved', () => {
    // The whole defect in one assertion.
    const migrateAt = RENAME.indexOf("mappings.classrooms[newName] = mappings.classrooms[selected]");
    const saveAt = RENAME.indexOf('saveClasses(classes);');
    assert.ok(migrateAt !== -1, 'the classroom-mapping migration must still exist');
    assert.ok(saveAt !== -1, 'the save must still exist');
    assert.ok(migrateAt < saveAt,
        'saveClasses stamps an unstamped class from this mapping, so migrating after it '
        + 'allocates a new id and splits the class from its own data');
});

test('the rename itself still happens, and only after the migration', () => {
    const migrateAt = RENAME.indexOf("mappings.classrooms[newName] = mappings.classrooms[selected]");
    const assignAt = RENAME.indexOf('classes[idx].name = newName;');
    assert.ok(assignAt !== -1, 'the rename must still happen');
    assert.ok(migrateAt < assignAt, 'migrate under the old name while it is still the old name');
});

test('the condition assignment is still migrated', () => {
    // Order-independent — conditions are keyed by name, not by spec id — but
    // it must not have been lost in the reshuffle.
    assert.match(RENAME, /assignments\[newName\] = assignments\[selected\]/);
    assert.match(RENAME, /delete assignments\[selected\]/);
    // The second argument names the classes the rename changed, and the
    // save writes only those: the old name's pin is cleared (so the
    // teacher's other browsers drop it) and the new name's set. Without the
    // old name, the class would stay pinned under both.
    assert.match(RENAME, /saveConditionAssignments\(assignments, \[selected, newName\]\)/);
});

test('the guards that make a rename safe are all still in front of it', () => {
    const guardsBefore = RENAME.indexOf('classes[idx].name = newName;');
    for (const [what, needle] of [
        ['empty name', "if (!newName)"],
        ['unchanged name', 'newName === selected'],
        ['duplicate name', 'A class with the same name already exists'],
        ['reserved sandbox name', 'reserved for the testing sandbox'],
        ['class actually exists', "classes.findIndex(c => c.name === selected)"],
    ]) {
        const at = RENAME.indexOf(needle);
        assert.ok(at !== -1, `the ${what} guard must still exist`);
        assert.ok(at < guardsBefore, `the ${what} guard must run before anything is written`);
    }
});

test('saveClasses still allocates only as a last resort', () => {
    // If saveClasses ever stopped preferring the read-only lookup, every save would
    // start minting ids and the ordering above would stop being enough.
    const at = HUB.indexOf('function saveClasses(classes)');
    const body = HUB.slice(at, at + 3000);
    const lookupAt = body.indexOf('lookupClassroomPseudoId(c.name)');
    const allocAt = body.indexOf('getClassroomPseudoId(c.name)');
    assert.ok(lookupAt !== -1 && allocAt !== -1);
    assert.ok(lookupAt < allocAt, 'read-only lookup must be tried before allocating');
    assert.match(body, /if \(out\.specId\) return out;/,
        'an already-stamped class must keep its id untouched');
});
