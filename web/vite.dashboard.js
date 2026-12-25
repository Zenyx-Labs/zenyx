// Builds the dashboard into ../dashboard, which the npm package carries.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({ root: at('./dashboard'), base: './', publicDir: at('./dashboard/public'), build: { outDir: at('../dashboard'), emptyOutDir: true, assetsInlineLimit: 0, modulePreload: { polyfill: false } } });
