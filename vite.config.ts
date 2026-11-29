import { defineConfig } from 'vite';

export default defineConfig({
  base: '/roads/',
  build: { target: 'es2022', sourcemap: false }
});