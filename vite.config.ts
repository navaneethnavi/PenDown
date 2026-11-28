import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/PenDown/',
  test: {
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'http://localhost/PenDown/' } }, // gives tests localStorage
    // Node 22+ has its own (disabled) localStorage that hides jsdom's; switch it off.
    poolOptions: { forks: { execArgv: ['--no-experimental-webstorage'] } },
    include: ['tests/unit/**/*.test.ts'],
  },
});
