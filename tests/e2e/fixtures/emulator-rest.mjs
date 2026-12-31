/**
 * The local Auth and Firestore emulators, over their REST APIs, for the
 * emulator flow specs (e2e/emulator-flows.spec.mjs, run by
 * `npm run test:flows`).
 *
 * Every call goes to the loopback hosts `firebase emulators:exec` exported
 * (FIRESTORE_EMULATOR_HOST, FIREBASE_AUTH_EMULATOR_HOST) and carries the
 * emulators' own owner token ('Authorization: Bearer owner'), which the
 * emulators accept in place of an admin credential and no real Firebase
 * backend accepts at all. Anything that is not a loopback host is refused
 * before a request is made, so a missing or wrong variable cannot send a
 * seed write anywhere else.
 *
 * The project is the demo project ar-app/firebase-config.js uses in emulator
 * mode: a `demo-` id, which no Firebase backend serves.
 */

export const PROJECT = 'demo-ar-vet-px';

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost):\d+$/;

function host(name) {
    const value = process.env[name] || '';
    if (!LOOPBACK_HOST.test(value)) {
        throw new Error(`${name} is "${value}", not a loopback emulator host; refusing to seed`);
    }
    return value;
}

const fsBase = () => `http://${host('FIRESTORE_EMULATOR_HOST')}`;
const authBase = () => `http://${host('FIREBASE_AUTH_EMULATOR_HOST')}`;
const docsUrl = () => `${fsBase()}/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER = { Authorization: 'Bearer owner' };
const JSON_OWNER = { 'Content-Type': 'application/json', ...OWNER };

async function ok(res, what) {
    if (!res.ok) throw new Error(`${what}: ${res.status} ${await res.text()}`);
    return res;
}

// ─── Values ────────────────────────────────────────────────────────────────

/** A Firestore REST value from a plain JS value. Date becomes a timestamp. */
export function toValue(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
    switch (typeof v) {
        case 'string': return { stringValue: v };
        case 'boolean': return { booleanValue: v };
        case 'number': return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
        case 'object': return { mapValue: { fields: toFields(v) } };
        default: throw new Error(`cannot store ${typeof v}`);
    }
}

export function toFields(obj) {
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toValue(v)]));
}

/** A plain JS value from a Firestore REST value. Timestamps stay ISO strings. */
export function fromValue(v) {
    if (!v || typeof v !== 'object') return undefined;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('nullValue' in v) return null;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
    if ('mapValue' in v) return fromFields(v.mapValue.fields);
    return undefined;
}

export function fromFields(fields) {
    return Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, fromValue(v)]));
}

// ─── Firestore ─────────────────────────────────────────────────────────────

/** Empties the emulator's database. */
export async function clearFirestore() {
    await ok(await fetch(`${fsBase()}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
        { method: 'DELETE' }), 'clear Firestore');
}

/** Writes `data` as the whole document at `path`, as the owner (rules bypassed). */
export async function setDoc(path, data) {
    await ok(await fetch(`${docsUrl()}/${path}`, {
        method: 'PATCH', headers: JSON_OWNER, body: JSON.stringify({ fields: toFields(data) }),
    }), `set ${path}`);
}

/** Many writes, 400 to a commit, as the owner. */
async function commit(writes, what) {
    for (let i = 0; i < writes.length; i += 400) {
        await ok(await fetch(`${docsUrl()}:commit`, {
            method: 'POST', headers: JSON_OWNER, body: JSON.stringify({ writes: writes.slice(i, i + 400) }),
        }), what);
    }
}
const docName = (path) => `projects/${PROJECT}/databases/(default)/documents/${path}`;

/** setDoc for many: `docs` as [path, data] pairs. */
export const setDocs = (docs) => commit(docs.map(([path, data]) => ({ update: { name: docName(path), fields: toFields(data) } })), 'set documents');

/** Sets the fields of `patch` on every document of `paths`, the others left; a null field is removed. */
export function patchDocs(paths, patch) {
    const fields = toFields(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null)));
    return commit(paths.map((path) => ({
        update: { name: docName(path), fields }, updateMask: { fieldPaths: Object.keys(patch) }, currentDocument: { exists: true },
    })), 'patch documents');
}

/** Deletes every document of `paths`. */
export const deleteDocs = (paths) => commit(paths.map((path) => ({ delete: docName(path) })), 'delete documents');

/** The document at `path` as a plain object, or null. */
export async function readDoc(path) {
    const res = await fetch(`${docsUrl()}/${path}`, { headers: OWNER });
    if (res.status === 404) return null;
    await ok(res, `get ${path}`);
    return fromFields((await res.json()).fields);
}

/** Every document of a top-level collection, each with its `id`. */
export async function listDocs(collection) {
    const out = [];
    let pageToken = '';
    do {
        const res = await ok(await fetch(`${docsUrl()}/${collection}?pageSize=300${pageToken ? `&pageToken=${pageToken}` : ''}`,
            { headers: OWNER }), `list ${collection}`);
        const body = await res.json();
        for (const d of body.documents || []) out.push({ id: d.name.split('/').pop(), ...fromFields(d.fields) });
        pageToken = body.nextPageToken || '';
    } while (pageToken);
    return out;
}

// ─── Auth ──────────────────────────────────────────────────────────────────

/** Deletes every account in the Auth emulator. */
export async function clearAuth() {
    await ok(await fetch(`${authBase()}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' }), 'clear Auth');
}

/**
 * An e-mail/password account with a chosen uid, its e-mail verified (as the
 * rules' verifiedPerson() needs), and optional custom claims.
 */
export async function createAccount({ uid, email, password, displayName, claims }) {
    const base = `${authBase()}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}`;
    await ok(await fetch(`${base}/accounts`, {
        method: 'POST', headers: JSON_OWNER,
        body: JSON.stringify({ localId: uid, email, password, displayName, emailVerified: true }),
    }), `create account ${uid}`);
    if (claims) {
        await ok(await fetch(`${base}/accounts:update`, {
            method: 'POST', headers: JSON_OWNER,
            body: JSON.stringify({ localId: uid, customAttributes: JSON.stringify(claims) }),
        }), `claims for ${uid}`);
    }
}

/** Every account in the Auth emulator, as the emulator lists them. */
export async function listAccounts() {
    const res = await ok(await fetch(`${authBase()}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:batchGet?maxResults=500`,
        { headers: OWNER }), 'list accounts');
    return (await res.json()).users || [];
}
