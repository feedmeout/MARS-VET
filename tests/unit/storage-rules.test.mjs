import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource } from './source.mjs';

test('storage.rules: a teacher upload requires an activated teacher in the caller\'s own folder', () => {
    const rules = repoSource('storage.rules').replace(/\/\/.*$/gm, '');
    const uploads = rules.split('match /teacher-uploads/{ownerUid}/{fileName} {')[1].split('}')[0];
    const write = uploads.match(/allow write: if ([^;]+);/)[1];
    assert.match(write, /&& request\.auth\.uid == ownerUid/);
    assert.match(write, /&& firestore\.get\(\/databases\/\(default\)\/documents\/teachers\/\$\(request\.auth\.uid\)\)\.data\.activated == true/);
    assert.doesNotMatch(write, /\|\|/);
});
