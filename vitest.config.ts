import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@stallion-ai\/contracts\/(.+)$/,
        replacement: path.resolve(__dirname, './packages/contracts/src/$1.ts'),
      },
      {
        find: '@stallion-ai/contracts',
        replacement: path.resolve(
          __dirname,
          './packages/contracts/src/index.ts',
        ),
      },
    ],
  },
  test: {
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    globals: true,
    exclude: [
      'tests/**',
      'node_modules/**',
      'packages/**/node_modules/**',
      'examples/**/node_modules/**',
      'vendor/**',
      'packages/connect/src/__tests__/qr-round-trip.test.ts',
      '.omx/**',
      '.stallion-ai/**',
      '.work-agent/**',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'json-summary'],
      include: ['src-server/**/*.ts'],
      exclude: ['**/__tests__/**', '**/__test-utils__/**', '**/*.d.ts'],
      thresholds: {
        statements: 30,
        branches: 65,
        functions: 50,
        lines: 30,
      },
    },
  },
});
