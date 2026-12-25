/**
 * A teacher's question may have more than four options (the story form takes any
 * number). The letters on the phones stopped at D, so the fifth option had an
 * empty circle, while the printed set, the teacher's answer key and the line
 * "… suggests E" named it by its letter.
 * Fails against the unmodified tree: 1 of 1.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './source.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DS = readSource(resolve(repo, 'ar-app/js/decision-system.js'), 'utf8');

function method(sig) {
    const at = DS.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found');
    return DS.slice(at, DS.indexOf('\n    }\n', at) + 6);
}

test('every option of a question has its letter, also after the fourth', () => {
    const element = () => ({ dataset: {}, classList: { add() {} }, setAttribute() {}, children: [], appendChild(el) { this.children.push(el); } });
    const ctx = vm.createContext({ document: { createElement: element, getElementById: () => null }, String });
    vm.runInContext(`globalThis.ds = { ${method('renderOptions(options) {')}, ${method('_optionLetter(optionId) {')} };`, ctx);
    const options = Array.from({ length: 7 }, (_, i) => ({ id: 'opt' + (i + 1), text: 'Option ' + (i + 1) }));
    Object.assign(ctx.ds, {
        optionsElement: element(), currentDecision: { options }, getText: (t) => t,
        _canSubmit: () => true, _discussHoldActive: () => false, _renderGateNote() {}, _renderSuggestionBadges() {}
    });
    ctx.ds.renderOptions(options);
    const letters = ctx.ds.optionsElement.children.map((btn) => btn.children[0].textContent);
    assert.deepEqual([...letters], ['A', 'B', 'C', 'D', 'E', 'F', 'G']);
    assert.deepEqual(options.map((o) => ctx.ds._optionLetter(o.id)), [...letters], 'the lines that name an option use the same letter');
});
