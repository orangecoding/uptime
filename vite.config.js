import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // .env belongs to the backend. Vite would read NODE_ENV=development from it and bundle the
  // development build of React into `yarn build`. The UI needs no VITE_ variables.
  envDir: false,
  // Footer and sign-in page read this. Baked in at build time, so package.json never ships.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: {
    // Backend runs from the IDE on the port from .env.
    proxy: { '/api': `http://localhost:${process.env.PORT ?? 3040}` },
  },
  test: {
    projects: [
      {
        test: {
          name: 'server',
          environment: 'node',
          include: ['lib/**/*.test.js'],
          // config.js validates process.env at import time. Without this every server test
          // fails on `Invalid PORT: undefined` — .env is gitignored, so CI has nothing.
          setupFiles: ['./lib/test-setup.js'],
        },
      },
      {
        extends: true,
        test: {
          name: 'client',
          environment: 'jsdom',
          globals: true,
          include: ['src/**/*.test.jsx'],
          setupFiles: ['./src/test-setup.js'],
        },
      },
    ],
  },
});
