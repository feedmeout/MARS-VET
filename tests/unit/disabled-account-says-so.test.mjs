/**
 * A person whose account an administrator has switched off is told so.
 *
 * Firebase answers the sign-in with auth/user-disabled. Neither sign-in page
 * knew the code, so both said "Sign in failed. Please try again.", and trying
 * again could never help.
 *
 * Fails against the unmodified tree: 2 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (rel) => readFileSync(new URL('../../ar-app/' + rel, import.meta.url), 'utf8');
const TABLE = read('js/login-i18n.js');

for (const [page, el] of [['student', 'Ρώτησε'], ['teacher', 'Επικοινωνήστε']]) {
    test(`${page} sign-in: a switched-off account gets its own message in both languages`, () => {
        const src = read(`js/pages/${page}-login/login.js`);
        const at = src.indexOf('function authErrorMessage(');
        const body = src.slice(at, src.indexOf('\n        }', at) + 10);
        const asked = [];
        const say = (key, en) => { asked.push(key); return en; };
        const said = vm.runInNewContext(`${body}; authErrorMessage('auth/user-disabled', 'generic', 'Sign in failed.')`,
            { tT: say, joinI18n: say });
        assert.match(said, /^Your account is switched off\. /);
        const line = TABLE.split('\n').find((l) => l.trim().startsWith(`'${asked[0]}'`));
        assert.ok(line && line.includes(said), 'the table holds the same English words');
        assert.ok(line.includes(el), 'and the Greek ones, in the voice of the page');
    });
}
