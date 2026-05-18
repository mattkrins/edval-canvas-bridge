// @ts-check
import { createConfig } from './eslint.config.base.mjs';

export default createConfig(
  import.meta.dirname,
  {
    ignores: [
      'node_modules/',
      'dist/',
      'coverage/',
      'packages/*/dist/',
      'packages/*/coverage/',
      'deploy/windows/bin/',
    ],
  },
);
