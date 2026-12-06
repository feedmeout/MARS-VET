/**
 * The e2e suite runs against a local server unless told otherwise.
 *
 * Most specs boot the page's own firebase-config.js, so a run against a
 * deployed URL writes to the real Firebase project. tests/playwright.config.mjs
 * therefore defaults BASE_URL to the local server CI uses and refuses any
 * non-local URL unless E2E_ALLOW_LIVE=1 is also set. Each case loads the real
 * config in a child process and checks what it resolves to.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const testsDir = resolve(here, '..');
const configUrl = pathToFileURL(resolve(testsDir, 'playwright.config.mjs')).href;

function loadConfig(env) {
    const childEnv = { ...process.env };
    delete childEnv.BASE_URL;
    delete childEnv.E2E_ALLOW_LIVE;
    Object.assign(childEnv, env);
    const script = `const m = await import(${JSON.stringify(configUrl)});`
        + ' process.stdout.write(String(m.default.use.baseURL));';
    return spawnSync(process.execPath, ['--input-type=module', '-e', script],
        { cwd: testsDir, env: childEnv, encoding: 'utf8' });
}

test('with no BASE_URL the suite targets the local server', () => {
    const r = loadConfig({});
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'http://127.0.0.1:5050');
});

test('a local BASE_URL is used as given', () => {
    const r = loadConfig({ BASE_URL: 'http://localhost:8085' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'http://localhost:8085');
});

test('the live site is refused without E2E_ALLOW_LIVE', () => {
    const r = loadConfig({ BASE_URL: 'https://ar-vet.web.app' });
    assert.notEqual(r.status, 0, 'loading the config must fail');
    assert.match(r.stderr, /E2E_ALLOW_LIVE=1/);
});

test('a preview channel is refused the same way', () => {
    const r = loadConfig({ BASE_URL: 'https://ar-vet--pr-123-abcd.web.app' });
    assert.notEqual(r.status, 0, 'loading the config must fail');
});

test('the live site is allowed when E2E_ALLOW_LIVE=1 is set', () => {
    const r = loadConfig({ BASE_URL: 'https://ar-vet.web.app', E2E_ALLOW_LIVE: '1' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'https://ar-vet.web.app');
});
