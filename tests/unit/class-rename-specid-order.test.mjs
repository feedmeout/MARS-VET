/**
 * Renaming a class keeps it with its own research data.
 *
 * mcSettingsRenameClass migrates three things so a rename is cosmetic: the
 * condition assignment, the pseudonymised classroom mapping, and any active
 * session. Teams and events are tagged with the class's C## spec id, not its
 * name, and saveClasses stamps any class with no specId by looking its NAME up in
 * that same mapping (allocating a fresh id on a miss). So the mapping migrates
 * FIRST, then the class is renamed and saved: the lookup finds the old id and
 * stamps that. The other order would stamp a brand new id and then point the new
 * name back at the old one, splitting the class record from its teams and events.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readSource(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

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
