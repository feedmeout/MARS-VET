import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration.
 *
 * Tests run against `BASE_URL`, which defaults to a local static server on
 * http://127.0.0.1:5050 (the address CI uses). Many specs put the in-page
 * Firebase fake (e2e/fixtures/fake-firebase.js) in place of the page's own
 * firebase-config.js, but the demo specs and a few others boot that file, so
 * a run against a deployed site can write to the real Firebase project: any
 * non-local BASE_URL is refused unless E2E_ALLOW_LIVE=1 is set as well.
 */
const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5050';
const isLocalTarget = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(BASE_URL);
if (!isLocalTarget && process.env.E2E_ALLOW_LIVE !== '1') {
    throw new Error(
        `BASE_URL is ${BASE_URL}, which is not a local server, and these tests would write ` +
        'to the real Firebase project. Set E2E_ALLOW_LIVE=1 as well to run them there on purpose.');
}

// Workers reload this config without the CLI's --project argument.
if (process.argv.some((arg, i) => arg === '--project=webkit' || (arg === 'webkit' && process.argv[i - 1] === '--project'))) {
    process.env.PW_WEBKIT = '1';
}

export default defineConfig({
    testDir: '.',
    testMatch: ['e2e/**/*.spec.mjs', 'a11y/**/*.spec.mjs'],
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: process.env.CI ? 2 : undefined,
    reporter: process.env.CI ? [['github'], ['list']] : 'list',
    timeout: 30_000,
    use: {
        baseURL: BASE_URL,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        // Cert chain isn't what the e2e tests verify — Firebase Hosting
        // handles TLS. Tolerate sandboxed proxies that present their own CA.
        ignoreHTTPSErrors: true,
        // Sandboxed environments ship a system Chromium instead of the exact
        // build the installed Playwright version pins. Env-gated; inert in CI.
        ...(process.env.PW_CHROMIUM_PATH
            ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } }
            : {}),
    },
    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
        // Mobile profile — AR runs on phones; smoke-tests should cover the
        // mobile viewport so layout regressions surface in CI.
        {
            name: 'mobile-chrome',
            use: { ...devices['Pixel 7'] },
        },
        ...(!process.env.CI && isLocalTarget && process.env.PW_WEBKIT === '1' ? [{
            name: 'webkit',
            use: { ...devices['iPhone 13'], launchOptions: {} },
        }] : []),
    ],
});
