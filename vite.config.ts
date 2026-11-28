import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/PenDown/',
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts'],
  },
});
