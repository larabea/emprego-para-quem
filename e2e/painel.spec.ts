// Testes de ponta a ponta no subcaminho do GitHub Pages (/emprego-para-quem/).
// O site "fixture" usa dados 100% sintéticos; o site "vazio" usa public/data do repositório.
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';

const FIX = 'http://localhost:4321/emprego-para-quem/';
const VAZIO = 'http://localhost:4322/emprego-para-quem/';

function vigiarErros(page: Page) {
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) erros.push(`${r.status()} ${r.url()}`); });
  return erros;
}
const pronto = (page: Page) => page.waitForSelector('body[data-pronto="1"]', { timeout: 30_000 });

test('home no subcaminho: identidade, competência e "O que mudou"', async ({ page }) => {
  const erros = vigiarErros(page);
  await page.goto(FIX);
  await pronto(page);
  await expect(page.locator('h1')).toHaveText('Emprego para Quem?');
  await expect(page.getByText('Monitor das desigualdades no acesso ao emprego formal no Piauí.')).toBeVisible();
  await expect(page.locator('.faixa-sintetico')).toContainText('DADOS SINTÉTICOS');
  await expect(page.locator('#competencia')).toHaveText('outubro de 2026');
  const itens = page.locator('.mudou li');
  await expect(itens).toHaveCount(3);
  for (const t of ['Território:', 'Período:', 'Comparação:']) await expect(itens.first()).toContainText(t);
  await expect(page.locator('footer')).toContainText('Lara Beatriz de Carvalho Silva');
  expect(erros).toEqual([]);
});

test('mapa, legenda com zero/suprimido/indisponível e tabela equivalente', async ({ page }) => {
  await page.goto(FIX);
  await pronto(page);
  await expect(page.locator('#mapa1 canvas')).toBeVisible();
  const leg = page.locator('#legenda');
  for (const t of ['zero', 'suprimido (célula pequena)', 'dado indisponível']) await expect(leg).toContainText(t);
  await page.locator('#det-tabela summary').click();
  await expect(page.locator('#t-mapa tbody tr')).toHaveCount(224);
  await expect(page.locator('#t-mapa')).toContainText('suprimido');
  await expect(page.locator('#mapa-titulo')).toContainText('(%)');
  await expect(page.locator('#mapa-sub')).toContainText('acumulado em 12 meses');
  // clicar no mapa seleciona um município
  await page.locator('#mapa1').scrollIntoViewIfNeeded();
  const box = (await page.locator('#mapa1 canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page).toHaveURL(/geo=229\d{4}/);
  await expect(page.locator('#resumo-titulo')).toContainText('Município Fictício');
});

test('filtros vão para a URL e a URL restaura a análise', async ({ page }) => {
  await page.goto(FIX);
  await pronto(page);
  await page.selectOption('#f-dim', 'raca_cor');
  await expect(page).toHaveURL(/dim=raca_cor/);
  await page.selectOption('#f-grp', 'preta');
  await page.selectOption('#f-setor', 'comercio');
  await expect(page).toHaveURL(/grp=preta/);
  await expect(page).toHaveURL(/setor=comercio/);
  await expect(page.locator('#f-ocup')).toBeDisabled();
  const url = page.url();
  await page.goto(url);
  await pronto(page);
  await expect(page.locator('#f-dim')).toHaveValue('raca_cor');
  await expect(page.locator('#f-grp')).toHaveValue('preta');
  await expect(page.locator('#contexto')).toContainText('setor: Comércio');
  // período mensal desabilita ocupação
  await page.selectOption('#f-setor', 'tot');
  await page.selectOption('#f-per', 'm202609');
  await expect(page.locator('#f-ocup')).toBeDisabled();
  await expect(page.locator('#dica-ocup')).toContainText('12 meses');
});

test('busca por nome, comparação de até 3 municípios e limpar filtros', async ({ page }) => {
  await page.goto(FIX);
  await pronto(page);
  await page.fill('#f-geo', 'municipio ficticio 001');
  await page.locator('#f-geo').dispatchEvent('change');
  await expect(page.locator('#resumo-titulo')).toContainText('Município Fictício 001');
  for (const n of ['002', '003', '004']) {
    await page.fill('#f-cmp', `Município Fictício ${n}`);
    await page.locator('#f-cmp').dispatchEvent('change');
  }
  await expect(page.locator('#chips-cmp li')).toHaveCount(3);
  await expect(page.locator('#f-cmp')).toBeDisabled();
  await expect(page.locator('#resumo .resumo-geo')).toHaveCount(5); // selecionado + 3 + Piauí
  await expect(page).toHaveURL(/cmp=\d{7}(%2C|,)\d{7}(%2C|,)\d{7}/);
  await page.locator('#chips-cmp button').first().click();
  await expect(page.locator('#chips-cmp li')).toHaveCount(2);
  await page.click('#b-limpar');
  await expect(page).toHaveURL(FIX);
  await expect(page.locator('#chips-cmp li')).toHaveCount(0);
  await expect(page.locator('#resumo-titulo')).toContainText('Piauí');
});

test('demonstração: grupo → ocupações que cresceram → salário → downloads', async ({ page }) => {
  await page.goto(FIX);
  await pronto(page);
  await page.selectOption('#f-grp', 'mulher');
  await page.click('#aba-ocup');
  await expect(page).toHaveURL(/tema=ocup/);
  await expect(page.locator('#t-ocup tbody tr').first()).toBeVisible();
  await expect(page.locator('#t-ocup thead')).toContainText('grupo / denominador');
  await expect(page.locator('#g-ocup canvas')).toBeVisible();
  await page.selectOption('#f-nivel', 'sp');
  await expect(page.locator('#t-ocup tbody tr').first()).toContainText('Subgrupo principal');
  const dl1 = page.waitForEvent('download');
  await page.click('[data-csv="ocup"]');
  const csv1 = fs.readFileSync(await (await dl1).path(), 'utf-8');
  expect(csv1.charCodeAt(0)).toBe(0xfeff);
  expect(csv1).toContain('variacao_pontos_percentuais');
  // "Ver no mapa" aplica a ocupação ao mapa
  await page.selectOption('#f-nivel', 'gg');
  await page.locator('#t-ocup button[data-ocup]').first().click();
  await expect(page).toHaveURL(/ocup=gg/);
  await expect(page.locator('#contexto')).toContainText('ocupação:');
  // salário de entrada
  await page.click('#aba-sal');
  await expect(page.locator('#caixa-jor')).toBeVisible();
  await expect(page.locator('#t-sal')).toContainText('Todas as ocupações (diferença bruta)');
  await expect(page.locator('#sal-sub')).toContainText('R$ de outubro de 2026');
  await page.selectOption('#f-jor', 'integral');
  await expect(page).toHaveURL(/jor=integral/);
  const dl2 = page.waitForEvent('download');
  await page.click('[data-png="sal"]');
  const png = await dl2;
  expect(png.suggestedFilename()).toMatch(/\.png$/);
  expect(fs.statSync(await png.path()).size).toBeGreaterThan(5000);
  const dl3 = page.waitForEvent('download');
  await page.click('[data-csv="sal"]');
  const csv3 = fs.readFileSync(await (await dl3).path(), 'utf-8');
  expect(csv3).toContain('dentro da mesma ocupação');
  expect(csv3).toContain('diferença bruta');
});

test('CSV do mapa respeita o sigilo e informa denominador e situação', async ({ page }) => {
  await page.goto(FIX);
  await pronto(page);
  const dl = page.waitForEvent('download');
  await page.click('[data-csv="mapa"]');
  const txt = fs.readFileSync(await (await dl).path(), 'utf-8').replace(/^﻿/, '');
  const linhas = txt.trim().split(/\r\n/).map((l) => l.split(';'));
  const cab = linhas[0];
  expect(cab).toContain('admissoes_recorte_denominador');
  expect(cab).toContain('situacao');
  expect(linhas.length).toBe(1 + 1 + 224);
  const i = cab.indexOf('admissoes_grupo');
  const s = cab.indexOf('situacao');
  for (const l of linhas.slice(1)) {
    if (l[i] !== '') expect(Number(l[i]) === 0 || Number(l[i]) >= 10).toBeTruthy();
    if (l[s].startsWith('suprimido')) expect(l[i]).toBe('');
  }
});

test('mapas lado a lado com a mesma escala', async ({ page }) => {
  await page.goto(FIX);
  await pronto(page);
  await page.check('#chk-mapa2');
  await expect(page.locator('#caixa-mapa2')).toBeVisible();
  await expect(page.locator('#mapa2 canvas')).toBeVisible();
  await expect(page.locator('#mapa-sub')).toContainText('mesma escala');
  await expect(page).toHaveURL(/mapa2=1/);
});

test('ficha de impressão sem menu nem controles', async ({ page }) => {
  await page.goto(`${FIX}?dim=escolaridade&grp=sup_comp`);
  await pronto(page);
  const href = await page.locator('#b-ficha').getAttribute('href');
  expect(href).toContain('/emprego-para-quem/ficha/?');
  await page.goto(new URL(href!, FIX).toString());
  await pronto(page);
  await expect(page.locator('header.topo')).toHaveCount(0);
  await expect(page.locator('#filtros')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Imprimir / salvar em PDF' })).toBeVisible();
  await expect(page.locator('#ficha-contexto')).toContainText('Superior completo ou mais');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Imprimir / salvar em PDF' })).toBeHidden();
  const pdf = await page.pdf({ format: 'A4' });
  expect(pdf.byteLength).toBeGreaterThan(20_000);
  fs.mkdirSync('.e2e/saidas', { recursive: true });
  fs.writeFileSync('.e2e/saidas/ficha.pdf', pdf);
});

test('navegação entre páginas no subcaminho e teclado', async ({ page }) => {
  const erros = vigiarErros(page);
  await page.goto(FIX);
  await pronto(page);
  await page.keyboard.press('Tab');
  await expect(page.locator('.pular')).toBeFocused();
  await page.getByRole('link', { name: 'Metodologia' }).click();
  await expect(page).toHaveURL(`${FIX}metodologia/`);
  await expect(page.locator('h2', { hasText: 'Sigilo de células pequenas' })).toBeVisible();
  await page.getByRole('link', { name: 'Dados e fontes' }).first().click();
  await expect(page).toHaveURL(`${FIX}dados/`);
  await expect(page.locator('table').first()).toContainText('Novo Caged');
  await page.getByRole('link', { name: 'Painel' }).click();
  await expect(page).toHaveURL(FIX);
  await pronto(page);
  await page.locator('#aba-quem').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#aba-ocup')).toBeFocused();
  await expect(page.locator('#aba-ocup')).toHaveAttribute('aria-selected', 'true');
  expect(erros).toEqual([]);
});

test('estado sem dados: módulos indisponíveis sem inventar números', async ({ page }) => {
  const erros = vigiarErros(page);
  await page.goto(VAZIO);
  await pronto(page);
  await expect(page.locator('.faixa-sintetico')).toHaveCount(0);
  await expect(page.locator('#estado-indisp')).toBeVisible();
  await expect(page.locator('#competencia')).toHaveText('não disponível');
  await expect(page.locator('.mudou')).toContainText('Sem destaques');
  await expect(page.locator('#f-dim')).toBeDisabled();
  await expect(page.locator('#f-td')).toBeDisabled();
  await page.goto(`${VAZIO}dados/`);
  await expect(page.locator('table').first()).toContainText('indisponível');
  await expect(page.locator('table').first()).toContainText('desabilitado');
  expect(erros).toEqual([]);
});

test('celular: filtros recolhidos abrem com um toque @celular', async ({ page }) => {
  await page.goto(FIX);
  await pronto(page);
  await expect(page.locator('#filtros')).toBeHidden();
  await page.click('#b-abrir-filtros');
  await expect(page.locator('#filtros')).toBeVisible();
  await expect(page.locator('#b-abrir-filtros')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#g-comp canvas')).toBeVisible();
  const larg = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(larg).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
});
