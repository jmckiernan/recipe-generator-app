// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'expo-sqlite',
              importNames: ['useSQLiteContext', 'SQLiteProvider'],
              message:
                "Use useSQLiteContext from src/db/context: on the web the database can be open in another tab, and this tab reaches it through that one (src/db/tabs.ts).",
            },
          ],
        },
      ],
    },
  },
]);
