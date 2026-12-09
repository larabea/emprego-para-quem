// @ts-check
import { defineConfig } from 'astro/config';

// No GitHub Pages de projeto o site fica em https://USUARIO.github.io/REPOSITORIO/.
// O workflow define SITE_URL e BASE_PATH a partir do actions/configure-pages;
// localmente o padrão reproduz o mesmo subcaminho.
const base = process.env.BASE_PATH || '/emprego-para-quem/';
const site = process.env.SITE_URL || 'https://usuario.github.io';

export default defineConfig({
  site,
  // Usados só pelos testes de ponta a ponta (scripts/e2e-prepare.mjs).
  publicDir: process.env.EPQ_PUBLIC_DIR || './public',
  outDir: process.env.EPQ_OUT_DIR || './dist',
  base: base.endsWith('/') ? base : `${base}/`,
  trailingSlash: 'always',
  build: { format: 'directory', assets: '_astro' },
  vite: { build: { chunkSizeWarningLimit: 1500 } },
});
