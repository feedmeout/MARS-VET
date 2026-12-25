/**
 * A name goes into a message as it was typed.
 *
 * The hub and the student app put names into sentences with
 * text.replace('{name}', name). There a "$&", "$$" or "$'" in the name is a
 * replacement pattern: a class called "Ψύξη $&" was announced as
 * «Ψύξη {name}», and "$$" lost a sign. The value is now given by a function,
 * which String.replace writes as it is.
 *
 * Case 1 runs three of the real writers. Case 2 looks at every such call in
 * the hub, the team cards and the student app: one that puts in a name, a
 * title, an address or typed text must give it by a function.
 *
 * Fails against the unmodified tree: 2 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, hubSource, repoSource, loadMethod } from './source.mjs';

const HUB = hubSource();
const ODD = `$& $$ $' {team} <Άννα>`;
const hubT = (key, fallback) => fallback;

test('a student\'s and a class\'s name with a dollar sign stay whole', () => {
    const skip = loadMethod(HUB, '_skipLines', { hubT }, { in: 'MCStudentRoster' });
    assert.deepEqual(skip.call({ _label: () => ODD }, { already: ['a'], other: ['b'] }),
        [`Already in that team: ${ODD}`, `In a team of another of your classes: ${ODD}`]);

    const roster = loadMethod(HUB, '_row', { hubT, hubSearchText: String }, { in: 'MCStudentRoster' });
    const html = roster.call({ _esc: String, _selected: new Set() }, { name: ODD, email: 'a@x.gr' }, [], { kind: 'none' }, { selectable: true });
    assert.ok(html.includes(`aria-label="Team for ${ODD} (a@x.gr)"`), html);
    assert.ok(html.includes(`aria-label="Select ${ODD}"`));

    const all = loadMethod(HUB, '_row', { hubT }, { in: 'MCAllStudents' });
    const placed = all.call({ _esc: String, _assignment: () => ({ kind: 'member', team: { name: 'Team Atlas' } }), _classNameFor: () => ODD },
        { name: 'Άννα', email: 'a@x.gr', docId: 'u' });
    assert.ok(placed.includes(`In Team Atlas · ${ODD}`), placed);
});

test('every name, title, address and typed text is given by a function', () => {
    const typed = /\.replace\('\{(?:name|names|cls|class|email|scenario|title|subject|place|prior|label|answer|g|school)\}',\s*(?!\s|\(\)\s*=>)([^\n]{0,60})/g;
    // Words of the app itself, which hold no dollar sign.
    const own = /^(?:current\)|sbObjName\(|hubTemplateText\()/;
    for (const [where, src] of [['hub', HUB], ['student app', appSource()], ['team cards', repoSource('ar-app/js/team-manager-ui.js')]]) {
        const left = [...src.matchAll(typed)].map((m) => m[1]).filter((v) => !own.test(v));
        // The team cards' other names are the app's own ("Team Atlas").
        assert.deepEqual(left.filter((v) => !/_esc\(teamName\)/.test(v)), [], where);
    }
});
