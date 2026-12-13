// ESLint flat config (ESLint 10, installed in tests/). Correctness rules only,
// all at "warn". CI runs it with `npm run lint` in tests/ and fails only on
// errors, such as a file that does not parse.
//
// no-undef is left off on purpose: the pages share hundreds of globals
// across classic <script> files, and declaring them is follow-up work.
// The pages hold no inline script (the Content-Security-Policy refuses it):
// their code is in ar-app/js/pages/ and linted with the rest.
const rules = {
    'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
    'no-dupe-keys': 'warn',
    'no-duplicate-case': 'warn',
    'no-unreachable': 'warn',
    'no-redeclare': 'warn',
    'no-self-assign': 'warn',
    'no-dupe-class-members': 'warn',
    'no-func-assign': 'warn',
    'no-unsafe-finally': 'warn',
    'no-constant-binary-expression': 'warn',
    'no-dupe-else-if': 'warn',
};

export default [
    {
        // Existing code carries eslint-disable comments for rules this config does not enable.
        linterOptions: { reportUnusedDisableDirectives: 'off' },
    },
    {
        ignores: [
            'ar-app/vendor/**',
            'ar-app/scenarios-*.js',
            'ar-app/js/ar-scenes/**',
            '**/node_modules/**',
            'tests/playwright-report/**',
            'tests/test-results/**',
            '.firebase/**',
        ],
    },
    {
        files: ['ar-app/**/*.js'],
        languageOptions: { ecmaVersion: 2022, sourceType: 'script' },
        rules,
    },
    {
        // An ES module among the page scripts: ar-depth.js loads it with import().
        files: ['ar-app/js/ar-models.js'],
        languageOptions: { sourceType: 'module' },
    },
    {
        // The 3D test page's own code, a module (it imports three.js).
        files: ['ar-app/js/pages/test-3d-cooler/*.js'],
        languageOptions: { ecmaVersion: 2022, sourceType: 'module' },
    },
    {
        files: ['**/*.mjs'],
        languageOptions: { ecmaVersion: 2022, sourceType: 'module' },
        rules,
    },
];
