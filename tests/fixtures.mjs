/**
 * Shared Playwright fixtures.
 *
 * App Check debug-token injection
 * --------------------------------
 * reCAPTCHA v3 (the App Check provider — see docs/APPCHECK.md) cannot produce a
 * valid token in headless CI or on localhost. Once an operator sets a site key
 * in `ar-app/firebase-config.js` AND turns on Firestore App Check enforcement
 * on the `ar-vet` project, every request from the e2e job would be rejected —
 * the smoke tests load the real Firebase SDK against the live project.
 *
 * To keep e2e green under enforcement, we inject an App Check **debug token**
 * (registered once via Console → App Check → Manage debug tokens) into every
 * page BEFORE the app's own scripts run. `firebase-config.js` reads
 * `window.APP_CHECK_DEBUG_TOKEN` and forwards it to
 * `self.FIREBASE_APPCHECK_DEBUG_TOKEN` before `appCheck().activate()`.
 *
 * INERT BY DEFAULT: when `APP_CHECK_DEBUG_TOKEN` is unset (today, and on any
 * PR without the CI secret), the fixture does nothing and pages behave exactly
 * as before. It only activates once the operator wires the secret — matching
 * the "off by default" App Check rollout.
 *
 * Specs import `{ test, expect }` from fixtures.mjs instead of
 * `@playwright/test` so the fixture applies everywhere automatically.
 */
import { test as base, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const APP_CHECK_DEBUG_TOKEN = process.env.APP_CHECK_DEBUG_TOKEN || '';

const FAKE_FIREBASE = readFileSync(new URL('./e2e/fixtures/fake-firebase.js', import.meta.url), 'utf8');

/**
 * Put the in-page Firebase fake (e2e/fixtures/fake-firebase.js) in place of
 * the page's own firebase-config.js, and keep the gstatic SDK scripts from
 * loading, on every page the context opens. Nothing the pages do can then
 * reach a Firebase project, whatever key the served copy of the app holds.
 *
 * `user` is who the fake reports as signed in: its activated teacher when
 * left out; null for a device nobody has signed in on (a student's).
 *
 * A spec on the fixture's own context sets `test.use({ fakeFirebase: true })`
 * (or `{ user: null }`); one that opens a context itself calls this.
 */
export async function installFakeFirebase(context, { user } = {}) {
    if (user !== undefined) {
        await context.addInitScript((u) => { window.__FAKE_FIREBASE_USER = u; }, user);
    }
    await context.route('**/firebase-config.js', (route) => route.fulfill({
        contentType: 'application/javascript',
        body: FAKE_FIREBASE,
    }));
    // Refused, not answered: the pages load the SDK with an integrity hash,
    // which a stand-in body fails with an error of its own on the console.
    await context.route('https://www.gstatic.com/firebasejs/**', (route) => route.abort('blockedbyclient'));
}

/**
 * Wait until a page (or frame) has finished drawing what it shows: its fonts
 * loaded, no transition or finite animation still running (a looping one,
 * such as a ring's pulse, never ends and is not waited for), and no node or
 * text added, removed or changed for `quiet` ms. For a check that reads the
 * whole screen (an audit, a layout measurement) once it is at rest, where a
 * fixed wait would guess how long the drawing takes.
 */
export async function settled(target, { quiet = 500, timeout = 20_000 } = {}) {
    const call = Math.random();
    await target.waitForFunction(({ q, call }) => {
        const w = window.__mvSettle || (window.__mvSettle = (() => {
            const s = { at: 0, call: null };
            new MutationObserver(() => { s.at = performance.now(); })
                .observe(document, { subtree: true, childList: true, characterData: true });
            return s;
        })());
        // Each wait counts its quiet from its own start.
        if (w.call !== call) { w.call = call; w.at = performance.now(); }
        const moving = document.getAnimations().some((a) => a.playState === 'running'
            && !(a.effect && a.effect.getComputedTiming().iterations === Infinity));
        if (moving || document.fonts.status !== 'loaded') w.at = performance.now();
        return performance.now() - w.at >= q;
    }, { q: quiet, call }, { timeout, polling: 100 });
}

// PX sandbox rig (tests/px-rig.mjs, `npm run test:px`): a spec that sets
// `test.use({ pxEmulator: true })` has its pages opted into the local
// emulators, on the ports `firebase emulators:exec` exported to the test process.
// No other spec is touched, and nothing happens unless PX_EMULATOR=1.
// firebase-config.js honours the opt-in only on 127.0.0.1 or localhost, and
// always as project demo-ar-vet-px.
const hostPort = (v, fallback) => Number(String(v || '').split(':').pop()) || fallback;
const PX_EMULATOR = process.env.PX_EMULATOR === '1'
    ? {
        fsPort: hostPort(process.env.FIRESTORE_EMULATOR_HOST, 8080),
        authPort: hostPort(process.env.FIREBASE_AUTH_EMULATOR_HOST, 9099),
    }
    : null;

/**
 * A context a spec opens itself, run as if the camera safety switch were off
 * (see prepareContext): the local-test flag js/camera-ar-config.js honours on
 * loopback hosts only, so the live host is never affected.
 */
export async function cameraSwitchOff(context) {
    await context.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = false; });
}

/**
 * The per-context setup every spec's `context` gets. Exported for a spec that
 * opens a second context itself (a student device beside the teacher's, say),
 * so that context starts exactly like the fixture's.
 */
export async function prepareContext(context, { pxEmulator = false, cameraSwitch = 'off' } = {}) {
    // The camera AR mode ships switched on:
    // a student in an AR class sees each station through the camera, with the
    // screen view as its fallback. The specs written for the screen view keep
    // testing the screen view: their pages run as if the switch were off (the
    // local-test flag js/camera-ar-config.js honours on loopback hosts only).
    // `test.use({ cameraSwitch: 'shipped' })` runs the app as it ships. The
    // camera mode's own specs launch their own browsers with a fake camera.
    if (cameraSwitch === 'off') await cameraSwitchOff(context);
    if (APP_CHECK_DEBUG_TOKEN) {
        // addInitScript runs before any page script on every page/iframe in
        // the context, so the token is in place before firebase-config.js.
        await context.addInitScript((token) => {
            window.APP_CHECK_DEBUG_TOKEN = token;
            self.FIREBASE_APPCHECK_DEBUG_TOKEN = token;
        }, APP_CHECK_DEBUG_TOKEN);
    }
    // The student login gate on index.html bounces direct visitors to
    // student-login.html once auth resolves without a real account (or
    // after its 4s timeout) — by design for students, but it tears down
    // any spec that drives the app shell directly (the navigation
    // destroys the page context mid-test). Enter the way a login flow
    // does: pre-set the session marker the gate checks. No spec asserts
    // the gate itself.
    await context.addInitScript(() => {
        try { sessionStorage.setItem('marsvet-entered', '1'); } catch (e) {}
    });
    if (pxEmulator && PX_EMULATOR) {
        await context.addInitScript((ports) => { window.MARSVET_USE_EMULATOR = ports; }, PX_EMULATOR);
    }
}

export const test = base.extend({
    pxEmulator: [false, { option: true }],
    cameraSwitch: ['off', { option: true }],
    // false, true (the fake's teacher signed in) or installFakeFirebase's options.
    fakeFirebase: [false, { option: true }],
    context: async ({ context, pxEmulator, cameraSwitch, fakeFirebase }, use) => {
        await prepareContext(context, { pxEmulator, cameraSwitch });
        if (fakeFirebase) await installFakeFirebase(context, fakeFirebase === true ? {} : fakeFirebase);
        await use(context);
    },
});

export { expect };
