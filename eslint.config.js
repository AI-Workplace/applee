// Lint rules: the recommended set, plus a few that catch real mistakes. Run with: npm run lint
const js = require('@eslint/js'), globals = require('globals');
module.exports = [
  { ignores: ['client/tailwind.css', 'server/weights/**', 'node_modules/**'] },
  js.configs.recommended,
  { files: ['**/*.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: { 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }], eqeqeq: ['error', 'always'], 'prefer-const': 'error', 'no-var': 'error' } },
  { files: ['client/app.js', 'client/config.js', 'client/train.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, ...globals.node } } },
];
