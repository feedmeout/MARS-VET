/**
 * The hub's two student lists (Students, and "Logged-in students" on a class's
 * Teams tab) find a student however a Greek teacher types the name, and the
 * search never empties the list without a word.
 *
 * Both compared the text letter for letter in small letters: "δημητρα" and
 * "ΔΗΜΗΤΡΑ" did not find «Δήμητρα», and a name registered in capitals was not
 * found by its ordinary spelling. On the Teams tab, addresses copied from an
 * e-mail ("a@x.gr, b@x.gr" on one line) and a name nobody has left an empty
 * list with no message.
 *
 * The real methods run over fake rows.
 *
 * Fails against the unmodified tree: 4 of 4.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, loadFn, loadMethod } from './source.mjs';

const HUB = hubSource();
const STUDENTS = [
    { name: 'Δήμητρα Αγγέλου', email: 'd1@x.gr' },
    { name: 'ΓΙΩΡΓΟΣ ΠΑΠΑΔΟΠΟΥΛΟΣ', email: 'g2@x.gr' },
    { name: 'Γιώργος Παπαδόπουλος', email: 'g3@x.gr' },
];
const hubT = (key, fallback) => fallback;
const hubSearchText = (() => { try { return loadFn(HUB, 'hubSearchText'); } catch (e) { return undefined; } })();

/** What the Teams tab shows for a text typed or pasted in its search. */
function teamsTab(typed) {
    const status = { textContent: '' };
    const rows = STUDENTS.map((s) => {
        const row = loadMethod(HUB, '_row', { hubT, hubSearchText }, { in: 'MCStudentRoster' });
        const html = row.call({ _esc: (x) => String(x ?? ''), _selected: new Set() }, s, [], { kind: 'none' }, {});
        const search = /data-search="([^"]*)"/.exec(html)[1];
        return { email: s.email, off: false, dataset: { account: s.email }, getAttribute: () => search,
            classList: { toggle(_, on) { this.owner.off = on; } } };
    });
    rows.forEach((r) => { r.classList.owner = r; });
    const document = {
        querySelectorAll: (sel) => (sel.includes('.mcsr-row') ? rows : []),
        getElementById: () => status,
    };
    loadMethod(HUB, 'filter', { hubT, hubSearchText, document }, { in: 'MCStudentRoster' }).call({ _containerId: 'x' }, typed);
    return { shown: rows.filter((r) => !r.off).map((r) => r.email), says: status.textContent };
}

/** What the Students page shows for the same text. */
function studentsPage(typed) {
    const html = loadMethod(HUB, '_rowsHtml', { hubT, hubSearchText }, { in: 'MCAllStudents' })
        .call({ _filter: typed, _students: STUDENTS, _row: (s) => s.email + ' ', _esc: String });
    return html.trim().split(' ');
}

test('a name is found without accents, in capitals and with either sigma', () => {
    for (const typed of ['Δήμητρα', 'δημητρα', 'ΔΗΜΗΤΡΑ', ' δήμητρα αγ']) {
        assert.deepEqual(teamsTab(typed).shown, ['d1@x.gr'], typed);
        assert.deepEqual(studentsPage(typed), ['d1@x.gr'], typed);
    }
    for (const typed of ['Γιώργος', 'γιωργος', 'ΓΙΩΡΓΟΣ', 'παπαδοπουλοσ']) {
        assert.deepEqual(teamsTab(typed).shown, ['g2@x.gr', 'g3@x.gr'], typed);
        assert.deepEqual(studentsPage(typed), ['g2@x.gr', 'g3@x.gr'], typed);
    }
});

test('addresses copied from an e-mail work like one address per line', () => {
    const want = teamsTab('d1@x.gr\ng3@x.gr');
    assert.deepEqual(want.shown, ['d1@x.gr', 'g3@x.gr']);
    for (const typed of ['d1@x.gr, g3@x.gr', 'D1@x.gr;g3@x.gr;', ' d1@x.gr\tg3@x.gr ', 'd1@x.gr, g3@x.gr\n']) {
        assert.deepEqual(teamsTab(typed), want, JSON.stringify(typed));
    }
});

test('a search that finds nobody says so', () => {
    assert.deepEqual(teamsTab('Κανένας'), { shown: [], says: 'No match.' });
    assert.deepEqual(teamsTab('Δήμητρα').says, '');
    assert.deepEqual(teamsTab(''), { shown: STUDENTS.map((s) => s.email), says: '' });
});

test('names among the addresses are still refused with the reason', () => {
    assert.deepEqual(teamsTab('Δήμητρα\nd1@x.gr\ng3@x.gr').says, 'Paste only email addresses, one per line.');
    assert.deepEqual(teamsTab('d1@x.gr, g3@x.gr\nΔήμητρα').says, 'Paste only email addresses, one per line.');
    assert.equal(teamsTab('d1@x.gr, g3@x.gr').shown.length, 2);
});
