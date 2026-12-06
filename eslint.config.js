import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['**/dist', '**/dist-staging','**/coverage', '**/test-results', '**/playwright-report']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['apps/web/src/**/*.{js,jsx}', 'apps/widget/**/*.{js,jsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // Playwright tests pass callbacks that run inside the browser page.
    files: ['apps/*/e2e/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // Spec 4: use theme tokens; never type hex colours in components.
    files: ['apps/web/src/**/*.jsx', 'apps/widget/**/*.jsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/#[0-9a-fA-F]{3,8}\\b/]',
          message: 'Use a theme token class (e.g. bg-dark-2) instead of a hex colour.',
        },
        {
          selector: 'TemplateElement[value.raw=/#[0-9a-fA-F]{3,8}\\b/]',
          message: 'Use a theme token class (e.g. bg-dark-2) instead of a hex colour.',
        },
      ],
    },
  },
])
