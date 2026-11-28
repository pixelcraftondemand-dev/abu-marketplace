import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

/**
 * Browser-check build: the real application, with Clerk aliased to a signed-out stub and
 * a dummy publishable key so main.tsx mounts the app. Store APIs are mocked by the test
 * runner, so no Supabase project, Clerk instance or network access is needed.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: /^@clerk\/react$/, replacement: path.resolve(import.meta.dirname, 'clerkStub.tsx') },
      { find: '@', replacement: path.resolve(import.meta.dirname, '../..') },
    ],
  },
  define: {
    'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY': JSON.stringify('pk_test_browser_checks'),
  },
  server: { hmr: false },
  build: {
    outDir: path.resolve(import.meta.dirname, '../../dist-browser-check'),
    emptyOutDir: true,
  },
});
