import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { registerHooks } from 'node:module';
import { guardOrExit, connect } from '../../scripts/px-lib.mjs';

let marker;
let resolvedProject;
export const applicationDefault = () => 'fake ADC';
export const initializeApp = (options) => ({ options: { ...options, projectId: resolvedProject ?? options.projectId } });
export const getAuth = () => ({});
export const getFirestore = () => ({
    collection: (collection) => ({
        doc: (doc) => ({
            async get() {
                assert.equal(`${collection}/${doc}`, 'pxSandbox/marker');
                return { exists: !!marker, data: () => marker };
            },
        }),
    }),
});

test('keyless PX uses application-default credentials and still checks the app project and marker', async (t) => {
    const hooks = registerHooks({
        resolve(specifier, context, next) {
            if (specifier.startsWith('firebase-admin/')) return { url: import.meta.url, shortCircuit: true };
            return next(specifier, context);
        },
    });
    t.after(() => hooks.deregister());
    let refusal;
    t.mock.method(console, 'error', (message) => { refusal = message; });
    t.mock.method(process, 'exit', (code) => { throw new Error(`exit ${code}: ${refusal}`); });

    const target = guardOrExit({ FIREBASE_PROJECT_ID: 'ar-vet-px' });
    marker = { px: true, projectId: 'ar-vet-px' };
    const { app } = await connect(target);
    assert.deepEqual(app.options, { projectId: 'ar-vet-px', credential: 'fake ADC' });

    for (marker of [null, { px: false, projectId: 'ar-vet-px' }, { px: true, projectId: 'ar-vet' }]) {
        await assert.rejects(connect(target), /exit 2: refusing: pxSandbox\/marker/);
    }
    resolvedProject = 'ar-vet';
    await assert.rejects(connect(target), /exit 2: refusing: the Admin app resolved project "ar-vet"/);
});
