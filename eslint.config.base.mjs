// @ts-check
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * @param {string} tsconfigRootDir
 * @param {...import('typescript-eslint').ConfigArray} extra
 * @returns {import('typescript-eslint').ConfigArray}
 */
export function createConfig(tsconfigRootDir, ...extra) {
  return tseslint.config(
    { ignores: ['*.mjs'] },
    eslint.configs.recommended,
    tseslint.configs.strictTypeChecked,
    {
      languageOptions: {
        parserOptions: {
          projectService: true,
          tsconfigRootDir,
        },
      },
    },
    ...extra,
  );
}
