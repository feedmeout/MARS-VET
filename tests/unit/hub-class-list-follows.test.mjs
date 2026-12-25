/**
 * A hub left open follows its teacher's class list from any other computer.
 *
 * The list was read from teacherClasses/{uid} at sign-in and never again. A
 * class renamed on a second computer kept its old name on the first, which
 * then said "No active session" over that class's running lesson; one deleted
 * there stayed, and Start gave it a lesson whose reports no Grading tab listed
 * after a reload. mcWatchClassList now follows the document, keeps the open
 * class by its id, and leaves a save of its own page alone.
 *
 * Fails against the unmodified tree: 6 of 6 (there was nothing that followed).
 * Passes with the fix: 6 of 6.
 *
 * Three more, each of which fails without its own fix. A week moved on the other
 * computer changed the class's badge, and an open Session tab went on offering
 * the old week's story, which Start then played in the new week's roles. And a
 * hub opened without a connection never followed the list at all. And after a
 * rename on the page itself, an older list still on its way closed the class.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { hubSource, fn } from './source.mjs';

const HUB = hubSource();
const B2 = { name: 'Β2', week: 1, specId: 'C01' }, G1 = { name: 'Γ1', week: 1, specId: 'C02' };

function page(open = 'Β2') {
    const store = new Map([['marsvet-classes', JSON.stringify([B2, G1])], ['marsvet-classes-owner-uid', 'uid-t']]);
    const doc = { classes: [B2, G1] }, drawn = [], picked = [];
    let heard = null, left = 0;
    const snap = (meta = {}) => ({ exists: true, metadata: meta, data: () => JSON.parse(JSON.stringify(doc)) });
    const ctx = vm.createContext({
        console, localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
        db: { collection: () => ({ doc: () => ({ get: async () => snap(), onSnapshot: (_o, f) => { heard = f; return () => { left += 1; }; } }) }) },
        AppState: { getSelectedClassName: () => open, setSelectedClass: (n) => { open = n; picked.push(n); } },
        saveClasses: { running: null }, mcRenderDetailHeader() {},
        getClasses: () => JSON.parse(store.get('marsvet-classes')),
        mcRenderClassList: () => drawn.push(JSON.parse(store.get('marsvet-classes')).map((c) => c.name)),
    });
    ctx.window = ctx;
    vm.runInContext(fn(HUB, 'mcWatchClassList'), ctx);
    ctx.mcWatchClassList('uid-t');
    return { ctx, store, drawn, picked, left: () => left, open: () => open,
        names: () => ctx.getClasses().map((c) => c.name),
        tell: (classes, meta) => { doc.classes = classes; return heard(snap(meta)); } };
}

test('a class renamed on another computer is renamed here, and stays open', async () => {
    const p = page('Β2');
    await p.tell([{ ...B2, name: 'Β2 Ψύξη' }, G1]);
    assert.deepEqual(p.drawn, [['Β2 Ψύξη', 'Γ1']]);
    assert.equal(p.open(), 'Β2 Ψύξη');
});

test('a class deleted on another computer leaves the list, and is not open any more', async () => {
    const p = page('Β2');
    await p.tell([G1]);
    assert.deepEqual([p.names(), p.open()], [['Γ1'], null]);
});

test('a class made there shows here, and the open one is not drawn again', async () => {
    const p = page('Γ1');
    await p.tell([B2, G1, { name: 'Δ1', specId: 'C03' }]);
    assert.deepEqual([p.names(), p.picked], [['Β2', 'Γ1', 'Δ1'], []]);
});

test('the browser’s own copy, an unchanged list and an empty one change nothing', async () => {
    const p = page();
    await p.tell([G1], { fromCache: true });
    await p.tell([B2, G1]);
    await p.tell([]);
    assert.deepEqual([p.names(), p.drawn], [['Β2', 'Γ1'], []]);
    p.store.set('marsvet-classes-owner-uid', 'uid-next');
    await p.tell([G1]);
    assert.deepEqual(p.names(), ['Β2', 'Γ1'], 'nor does a list that comes after the teacher signed out');
});

test('an older list that arrives during a save of the page does not undo the save', async () => {
    const p = page('Β2');
    let done;
    p.ctx.saveClasses.running = new Promise((r) => { done = r; });
    const heard = p.tell([B2, G1]);
    const saved = [{ ...B2, name: 'Β2α' }, G1];
    p.store.set('marsvet-classes', JSON.stringify(saved));
    p.ctx.AppState.setSelectedClass('Β2α');
    p.tell(saved, { fromCache: true });   // the document now holds the save
    p.ctx.saveClasses.running = null; done();
    await heard; await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual([p.names(), p.open()], [['Β2α', 'Γ1'], 'Β2α']);
});

test('a week moved there is the week of the open Session tab, and the timer set here stays', async () => {
    const p = page('Β2');
    const timer = { value: '60' };
    let offered = [];
    p.ctx.document = { getElementById: (id) => (id === 'mc-session-autolock' ? timer : null) };
    p.ctx.mcRenderActiveSubtab = () => {
        offered.push(`${p.ctx.mcActiveSubtab} ${p.ctx.getClasses().find((c) => c.name === p.open()).week}`);
        timer.value = '45';
    };
    p.ctx.mcActiveSubtab = 'session';
    await p.tell([{ ...B2, week: 2 }, G1]);
    assert.deepEqual([offered, timer.value], [['session 2'], '60']);
    // Another class's week, or a tab that shows no week, draws nothing again.
    await p.tell([{ ...B2, week: 2 }, { ...G1, week: 3 }]);
    p.ctx.mcActiveSubtab = 'grading';
    await p.tell([{ ...B2, week: 3 }, { ...G1, week: 3 }]);
    assert.equal(offered.length, 1);
    // Nor does a week that the page has just saved itself (its "Set to Week 4" stays); the server may name the fields in
    // another order.
    p.ctx.mcActiveSubtab = 'settings';
    p.ctx.window.currentTeacher = null;
    vm.runInContext(fn(HUB, 'saveClasses'), p.ctx);
    p.ctx.saveClasses.shown = p.ctx.getClasses();
    p.ctx.mcSanitiseClassSettings = (c) => c;
    p.ctx.saveClasses([{ ...B2, week: 4 }, { ...G1, week: 3 }], { ...B2, week: 4 });
    await p.tell([{ specId: 'C01', week: 4, name: 'Β2' }, { ...G1, week: 3 }]);
    assert.equal(offered.length, 1);
    // A second hub tab of the same browser saved it: the shared list has it, this page does not show it yet.
    p.store.set('marsvet-classes', JSON.stringify([{ ...B2, week: 5 }, { ...G1, week: 3 }]));
    await p.tell([{ ...B2, week: 5 }, { ...G1, week: 3 }]);
    assert.deepEqual(offered, ['session 2', 'settings 5']);
});

test('an older list that arrives after a rename on the page does not close the class', async () => {
    const p = page('Β2');
    p.ctx.window.currentTeacher = null;
    vm.runInContext(fn(HUB, 'saveClasses'), p.ctx);
    p.ctx.saveClasses.shown = p.ctx.getClasses();
    p.ctx.mcSanitiseClassSettings = (c) => c;
    p.ctx.saveClasses([{ ...B2, name: 'Β2α' }, G1], { ...B2, name: 'Β2α' }, false, 'Β2');
    p.ctx.AppState.setSelectedClass('Β2α');
    await p.tell([B2, { ...G1, week: 2 }]);              // the change of another computer, from before the rename
    await p.tell([{ ...B2, name: 'Β2α' }, { ...G1, week: 2 }]);
    assert.equal(p.open(), 'Β2α');
});

test('a hub opened without a connection follows the list once it is back', () => {
    const offline = HUB.slice(HUB.indexOf('if (readFailed) {'));
    assert.match(offline.slice(0, offline.indexOf('return;')), /mcWatchClassList\(user\.uid\)/);
});

test('sign-in starts it and sign-out stops it', () => {
    assert.match(HUB, /watchConditionPins\(\);\s*if \(typeof mcWatchClassList === 'function'\) mcWatchClassList\(user\.uid\);/);
    assert.match(fn(HUB, 'handleLogout'), /__mcClassesUnsub\(\)/);
});
