import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.{ts,mjs}'],
    globalSetup: ['./tests/helpers/global-setup.mjs'],
    testTimeout: 20_000,
    pool: 'forks',
  },
});
