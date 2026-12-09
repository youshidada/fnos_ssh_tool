import { defineConfig } from 'vite';

export default defineConfig({
  base: '/app/fn-webssh/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
