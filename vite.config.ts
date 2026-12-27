import { defineConfig } from 'vitest/config';

// base './': werkt onder elke map, dus ook op gebruikersnaam.github.io/repo/
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { include: ['test/**/*.test.ts'], testTimeout: 30000 },
});
