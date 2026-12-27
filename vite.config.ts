import { defineConfig } from 'vitest/config';

// base './': werkt onder elke map, dus ook op gebruikersnaam.github.io/repo/
export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    ...(mode === 'preview' ? { outDir: 'dist-single', assetsInlineLimit: 1e8, rolldownOptions: { output: { codeSplitting: false } } } : {}),
  },
  test: { include: ['test/**/*.test.ts'], testTimeout: 30000 },
}));
