// Prepara os dois sites usados nos testes de ponta a ponta, ambos no subcaminho
// /emprego-para-quem/ (igual ao GitHub Pages):
//   .e2e/site-fixture  -> dados 100% SINTÉTICOS gerados por tests/fixtures/gerar_fixture.py
//   .e2e/site-vazio    -> estado atual de public/data (módulos indisponíveis, se ainda não houve coleta)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const raiz = path.resolve(import.meta.dirname, '..');
const e2e = path.join(raiz, '.e2e');
const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { cwd: raiz, stdio: 'inherit', env: { ...process.env, ...env } });

fs.rmSync(e2e, { recursive: true, force: true });
fs.mkdirSync(e2e, { recursive: true });
const fonte = path.join(e2e, 'fonte');
run(py, ['tests/fixtures/gerar_fixture.py', fonte]);
const pub = path.join(e2e, 'public-fixture');
const pubOrig = path.join(raiz, 'public');
fs.cpSync(pubOrig, pub, { recursive: true, filter: (s) => path.relative(pubOrig, s).split(path.sep)[0] !== 'data' });
fs.rmSync(path.join(pub, 'data'), { recursive: true, force: true });
run(py, ['-m', 'pipeline.run', '--saida', path.join(pub, 'data'), '--sintetico',
  '--origem-ibge-localidades', path.join(fonte, 'localidades.json'), '--origem-ibge-malha', path.join(fonte, 'malha.geojson'),
  '--origem-cnae', path.join(fonte, 'cnae_secoes.json'), '--origem-ipca', path.join(fonte, 'ipca.json'),
  '--origem-caged', path.join(fonte, 'caged')],
  { EPQ_CACHE: path.join(e2e, 'cache'), EPQ_STAGING: path.join(e2e, 'staging'), EPQ_REF: path.join(e2e, 'ref') });
const astro = path.join(raiz, 'node_modules', 'astro', 'bin', 'astro.mjs');
run(process.execPath, [astro, 'build'], { EPQ_PUBLIC_DIR: pub, EPQ_OUT_DIR: path.join(e2e, 'site-fixture', 'emprego-para-quem'), BASE_PATH: '/emprego-para-quem/' });
run(process.execPath, [astro, 'build'], { EPQ_OUT_DIR: path.join(e2e, 'site-vazio', 'emprego-para-quem'), BASE_PATH: '/emprego-para-quem/' });
console.log('sites de teste prontos em .e2e/');
