// Painel interativo: filtros, mapa, resumo, gráficos e tabelas em atualização coordenada.
import {
  obter, tabela, seguro, participacao, mediana, contagem, rotuloPeriodo, rotuloMes,
  fmtPct, fmtInt, fmtReal, fmtPP, descrever, TEXTO_SITUACAO,
  type Tabela, type Valor, type Meta, type Municipio, type Periodos, type Manifesto, type Dimensao,
} from './dados';
import { PADRAO, lerURL, gravarURL, paraQuery, type Estado, type Tema } from './estado';
import { Mapa, cortesQuantis, RAMPA, COR_ZERO } from './mapa';
import { Grafico, composicao, serieMensal, halteres, pontosSalario, type LinhaComp, type Haltere, type PontoSal } from './graficos';
import { baixarCSV, baixarURL } from './csv';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const BASE: string = (window as unknown as { __BASE__: string }).__BASE__ || '/';

interface Ctx {
  ficha: boolean;
  man: Manifesto;
  meta: Meta;
  muns: Municipio[];
  nomes: Map<string, string>;
  per: Periodos | null;
  geo: { type: 'FeatureCollection'; features: { properties: { cd: string }; geometry: { coordinates: unknown } }[] } | null;
  e: Estado;
  padrao: Estado;
  terr?: { lista: { id: string; nome: string }[]; mun: Record<string, string> } | null;
  disponivel: boolean;
  mapa1?: Mapa;
  mapa2?: Mapa;
  g: Record<string, Grafico>;
  csv: Record<string, () => { nome: string; linhas: (string | number | null)[][] }>;
}

export async function iniciarPainel(raiz: HTMLElement, ficha: boolean) {
  const [man, meta] = await Promise.all([obter<Manifesto>('manifest.json'), obter<Meta>('meta/dimensoes.json')]);
  if (!man || !meta) throw new Error('manifesto ou metadados ausentes');
  // Só pede arquivos que o manifesto declara publicados (evita 404 em estados sem dados).
  const ok = (m: string) => ['ok', 'falhou_preservado'].includes(man.modulos[m]?.status ?? '');
  const [terrs, munTd] = ok('territorios') ? await Promise.all([
    obter<{ id: string; nome: string }[]>('meta/territorios.json', true),
    obter<Record<string, string>>('meta/municipio_territorio.json', true),
  ]) : [null, null];
  const [muns, per, geo] = await Promise.all([
    ok('ibge_localidades') ? obter<Municipio[]>('meta/municipios.json', true) : null,
    ok('agregados') ? obter<Periodos>('meta/periodos.json', true) : null,
    ok('ibge_malhas') ? obter<Ctx['geo']>('geo/pi-municipios.geojson', true) : null,
  ]);
  const disponivel = man.modulos.agregados?.status === 'ok' || man.modulos.agregados?.status === 'falhou_preservado';
  const perPadrao = per ? per.janelas[per.janelas.length - 1] ?? per.periodos[per.periodos.length - 1] : '';
  const padrao = PADRAO(perPadrao);
  const ctx: Ctx = {
    ficha, man, meta, muns: muns ?? [], nomes: new Map((muns ?? []).map((m) => [m.codigo_ibge, m.nome])),
    per, geo, e: lerURL(padrao), padrao, disponivel: disponivel && !!per, g: {}, csv: {},
  };
  ctx.nomes.set('22', 'Piauí');
  ctx.terr = terrs && munTd ? { lista: terrs, mun: munTd } : null;
  for (const t of terrs ?? []) ctx.nomes.set(`td:${t.id}`, `Território ${t.nome}`);
  montarFiltros(ctx);
  if (!ctx.disponivel) {
    const caixa = $('estado-indisp'); caixa.hidden = false;
    const ag = man.modulos.agregados, cg = man.modulos.caged;
    $('indisp-msg').textContent = `${cg?.mensagem || ag?.mensagem || 'Os agregados ainda não foram gerados.'} ` +
      (geo ? 'Enquanto isso, o mapa mostra todos os municípios como “dado indisponível”. ' : 'O mapa aparece depois da coleta da malha municipal do IBGE. ') +
      'Nenhum número é exibido sem fonte validada.';
    raiz.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('#filtros select, #filtros input, [role=tab], [data-png], [data-csv], #f-nivel, #chk-mapa2')
      .forEach((el) => { el.disabled = true; });
    ['pn-quem', 'pn-ocup', 'pn-sal', 'det-tabela'].forEach((id) => { $(id).hidden = true; });
  }
  ['comp', 'serie', 'ocup', 'sal'].forEach((k) => { ctx.g[k] = new Grafico($(`g-${k}`)); });
  if (geo) {
    ctx.mapa1 = new Mapa($('mapa1'), geo, 'Mapa do Piauí por município', (cd) => selecionarGeo(ctx, cd));
  } else {
    $('mapa1').innerHTML = '<p class="aviso" style="margin:1rem">Geometria municipal ainda não coletada da API de Malhas do IBGE. Veja “Dados e fontes”.</p>';
  }
  ligarEventos(ctx);
  await render(ctx);
}

// ---------------------------------------------------------------- filtros
function opcoes(sel: HTMLSelectElement, itens: [string, string][], valor: string) {
  sel.innerHTML = itens.map(([v, r]) => `<option value="${esc(v)}">${esc(r)}</option>`).join('');
  if (itens.some(([v]) => v === valor)) sel.value = valor;
}

function rotuloOcup(ctx: Ctx, rec: string): string {
  if (rec === 'tot') return 'Todas as ocupações';
  const [t, c] = rec.split(':');
  if (t === 'gg') return ctx.meta.cbo_grandes_grupos.find((g) => g.id === c)?.rotulo ?? `Grande grupo ${c}`;
  if (c === 'ign') return 'Ocupação não identificada';
  const r = ctx.meta.cbo_subgrupos_rotulos[c];
  return r ? `${c} — ${r}` : `Subgrupo principal ${c} da CBO`;
}
const dimAtual = (ctx: Ctx): Dimensao => ctx.meta.dimensoes.find((d) => d.id === ctx.e.dim) ?? ctx.meta.dimensoes[0];
const rotSetor = (ctx: Ctx, id: string) => (id === 'tot' ? 'Todos os setores' : ctx.meta.setores.find((s) => s.id === id)?.rotulo ?? id);
const nomeGeo = (ctx: Ctx, g: string) => ctx.nomes.get(g) ?? g;

function montarFiltros(ctx: Ctx) {
  const tdMsg = ctx.man.modulos.territorios?.mensagem ?? '';
  $('dica-td').textContent = ctx.man.modulos.territorios?.status === 'ok' ? '' : 'Desabilitado: composição municipal não verificada na fonte oficial do Estado.';
  $('dica-td').title = tdMsg;
  if (ctx.terr) {
    const sel = $<HTMLSelectElement>('f-td');
    sel.disabled = false;
    opcoes(sel, [['', 'Todos (sem filtro territorial)'], ...ctx.terr.lista.map((t) => [`td:${t.id}`, t.nome] as [string, string])], ctx.e.geo.startsWith('td:') ? ctx.e.geo : '');
  }
  $<HTMLDataListElement>('lista-mun').innerHTML = ['Piauí (todo o estado)', ...ctx.muns.map((m) => m.nome)]
    .map((n) => `<option value="${esc(n)}"></option>`).join('');
  opcoes($('f-dim'), ctx.meta.dimensoes.map((d) => [d.id, d.rotulo]), ctx.e.dim);
  opcoes($('f-setor'), [['tot', 'Todos os setores'], ...ctx.meta.setores.map((s) => [s.id, s.rotulo] as [string, string])], ctx.e.setor);
  const ocs: [string, string][] = [['tot', 'Todas as ocupações']];
  ctx.meta.cbo_grandes_grupos.forEach((g) => ocs.push([`gg:${g.id}`, `${g.id === 'ign' ? '' : g.id + ' · '}${g.rotulo}`]));
  opcoes($('f-ocup'), ocs, ctx.e.ocup);
  if (ctx.per) {
    const ps = [...ctx.per.janelas].reverse().map((p) => [p, `${rotuloPeriodo(p)} (12 meses)`] as [string, string])
      .concat([...ctx.per.periodos].filter((p) => p.startsWith('m')).reverse().map((p) => [p, rotuloPeriodo(p, true)] as [string, string]));
    opcoes($('f-per'), ps, ctx.e.per);
  }
}

/** Ajusta o estado às combinações que a base agregada realmente suporta. */
function normalizar(ctx: Ctx) {
  const e = ctx.e, per = ctx.per;
  if (per && !per.periodos.includes(e.per)) e.per = ctx.padrao.per;
  const d = dimAtual(ctx); e.dim = d.id;
  if (!d.grupos.some((g) => g.id === e.grp)) e.grp = d.grupos[0].id;
  if (e.geo !== '22' && !ctx.nomes.has(e.geo)) e.geo = '22';
  if (e.geo.startsWith('td:') && !ctx.terr) e.geo = '22';
  e.cmp = e.cmp.filter((c) => ctx.nomes.has(c) && c !== e.geo).slice(0, 3);
  const mensal = e.per.startsWith('m');
  if (e.tema === 'ocup' && mensal && per?.janelas.length) e.per = per.janelas[per.janelas.length - 1];
  if (e.per.startsWith('m') && e.ocup !== 'tot') e.ocup = 'tot';
  if (e.ocup !== 'tot' && e.setor !== 'tot') e.setor = 'tot';
  if (!/^(tot|gg:[\w]+|sp:[\w]+)$/.test(e.ocup)) e.ocup = 'tot';
  if (!ctx.meta.setores.some((s) => s.id === e.setor)) e.setor = 'tot';
  if (e.ocup.startsWith('sp:') && !Array.from($<HTMLSelectElement>('f-ocup').options).some((o) => o.value === e.ocup)) {
    const o = document.createElement('option'); o.value = e.ocup; o.textContent = rotuloOcup(ctx, e.ocup);
    $<HTMLSelectElement>('f-ocup').append(o);
  }
  if (!e.per.startsWith('a')) e.mapa2 = false;
}

function sincronizarControles(ctx: Ctx) {
  const e = ctx.e;
  $<HTMLSelectElement>('f-per').value = e.per;
  $<HTMLSelectElement>('f-dim').value = e.dim;
  opcoes($('f-grp'), dimAtual(ctx).grupos.map((g) => [g.id, g.rotulo]), e.grp);
  $<HTMLSelectElement>('f-setor').value = e.setor;
  $<HTMLSelectElement>('f-ocup').value = e.ocup;
  $<HTMLSelectElement>('f-jor').value = e.jor;
  $<HTMLSelectElement>('f-nivel').value = e.nivel;
  if (ctx.terr) $<HTMLSelectElement>('f-td').value = e.geo.startsWith('td:') ? e.geo : '';
  const geoIn = $<HTMLInputElement>('f-geo');
  if (document.activeElement !== geoIn) geoIn.value = e.geo === '22' || e.geo.startsWith('td:') ? '' : nomeGeo(ctx, e.geo);
  if (!ctx.disponivel) return;
  const mensal = e.per.startsWith('m');
  const fSetor = $<HTMLSelectElement>('f-setor'), fOcup = $<HTMLSelectElement>('f-ocup');
  fOcup.disabled = mensal || e.setor !== 'tot';
  fSetor.disabled = e.ocup !== 'tot';
  $('dica-ocup').textContent = mensal ? 'Ocupação só na visão acumulada em 12 meses.' : e.setor !== 'tot' ? 'Limpe o setor para filtrar ocupação.' : '';
  $('dica-setor').textContent = e.ocup !== 'tot' ? 'Setor e ocupação não são cruzados na base agregada.' : '';
  $('caixa-jor').hidden = e.tema !== 'sal';
  const temAnterior = !!anterior(ctx);
  $('rot-mapa2').hidden = !temAnterior;
  $<HTMLInputElement>('chk-mapa2').checked = e.mapa2 && temAnterior;
  $('chips-cmp').innerHTML = e.cmp.map((c) => `<li class="chip">${esc(nomeGeo(ctx, c))}<button type="button" data-remover="${c}" aria-label="Remover ${esc(nomeGeo(ctx, c))} da comparação">×</button></li>`).join('');
  $<HTMLInputElement>('f-cmp').disabled = e.cmp.length >= 3;
  $<HTMLInputElement>('f-cmp').placeholder = e.cmp.length >= 3 ? 'Limite de 3 municípios' : 'Digite e escolha';
  document.querySelectorAll<HTMLButtonElement>('[role=tab]').forEach((b) => {
    const sel = b.dataset.tema === e.tema;
    b.setAttribute('aria-selected', String(sel)); b.tabIndex = sel ? 0 : -1;
  });
  (['quem', 'ocup', 'sal'] as Tema[]).forEach((t) => { $(`pn-${t}`).hidden = t !== e.tema; });
  ($('b-ficha') as HTMLAnchorElement).href = `${BASE}ficha/${paraQuery(e, ctx.padrao)}`;
}

function anterior(ctx: Ctx): string | null {
  const j = ctx.per?.janelas ?? [];
  const i = j.indexOf(ctx.e.per);
  return i > 0 ? j[i - 1] : null;
}

function porNome(ctx: Ctx, nome: string): string | null {
  const n = semAcento(nome);
  if (!n || n.startsWith('piaui')) return '22';
  return ctx.muns.find((m) => semAcento(m.nome) === n)?.codigo_ibge ?? null;
}

function selecionarGeo(ctx: Ctx, cd: string) {
  if (!ctx.disponivel && ctx.ficha) return;
  ctx.e.geo = cd; void render(ctx);
}

function ligarEventos(ctx: Ctx) {
  const e = () => ctx.e;
  const ao = (id: string, f: (v: string) => void, ev = 'change') => $(id).addEventListener(ev, (x) => { f((x.target as HTMLInputElement).value); void render(ctx); });
  ao('f-per', (v) => { e().per = v; });
  ao('f-td', (v) => { e().geo = v || '22'; });
  ao('f-dim', (v) => { e().dim = v; e().grp = ''; });
  ao('f-grp', (v) => { e().grp = v; });
  ao('f-setor', (v) => { e().setor = v; });
  ao('f-ocup', (v) => { e().ocup = v; });
  ao('f-jor', (v) => { e().jor = v as Estado['jor']; });
  ao('f-nivel', (v) => { e().nivel = v as Estado['nivel']; });
  $('chk-mapa2').addEventListener('change', (x) => { e().mapa2 = (x.target as HTMLInputElement).checked; void render(ctx); });
  $('f-geo').addEventListener('change', (x) => {
    const cd = porNome(ctx, (x.target as HTMLInputElement).value);
    if (cd) { e().geo = cd; void render(ctx); }
  });
  $('f-cmp').addEventListener('change', (x) => {
    const inp = x.target as HTMLInputElement;
    const cd = porNome(ctx, inp.value);
    if (cd && cd !== '22' && !e().cmp.includes(cd) && e().cmp.length < 3) e().cmp.push(cd);
    inp.value = ''; void render(ctx);
  });
  $('chips-cmp').addEventListener('click', (x) => {
    const b = (x.target as HTMLElement).closest('button[data-remover]') as HTMLButtonElement | null;
    if (b) { e().cmp = e().cmp.filter((c) => c !== b.dataset.remover); void render(ctx); }
  });
  $('b-limpar').addEventListener('click', () => { ctx.e = { ...ctx.padrao, tema: ctx.e.tema, cmp: [] }; void render(ctx); });
  $('b-link').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); $('aviso-copia').textContent = 'Link copiado.'; }
    catch { $('aviso-copia').textContent = `Copie o endereço: ${location.href}`; }
    $('b-link').textContent = 'Link copiado'; setTimeout(() => { $('b-link').textContent = 'Copiar link'; }, 2000);
  });
  const btnF = document.getElementById('b-abrir-filtros');
  btnF?.addEventListener('click', () => {
    const f = $('filtros'); const fechado = f.dataset.fechado === 'true';
    f.dataset.fechado = String(!fechado); btnF.setAttribute('aria-expanded', String(fechado));
    btnF.textContent = fechado ? 'Fechar filtros' : 'Abrir filtros';
  });
  const abas = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=tab]'));
  abas.forEach((b, i) => {
    b.addEventListener('click', () => { e().tema = b.dataset.tema as Tema; void render(ctx); });
    b.addEventListener('keydown', (k) => {
      const d = k.key === 'ArrowRight' ? 1 : k.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      const alvo = abas[(i + d + abas.length) % abas.length]; alvo.focus(); alvo.click();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('[data-png]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.png as string;
    const url = k === 'mapa' ? ctx.mapa1?.png() : ctx.g[k]?.png();
    if (url) baixarURL(url, `emprego-para-quem_${k}_${ctx.e.per}.png`);
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-csv]').forEach((b) => b.addEventListener('click', () => {
    const f = ctx.csv[b.dataset.csv as string]; if (!f) return;
    const r = f(); baixarCSV(r.nome, r.linhas);
  }));
  $('t-mapa').addEventListener('click', (x) => {
    const b = (x.target as HTMLElement).closest('button[data-geo]') as HTMLButtonElement | null;
    if (b) { selecionarGeo(ctx, b.dataset.geo as string); return; }
    const o = (x.target as HTMLElement).closest('button[data-ordem]') as HTMLButtonElement | null;
    if (o) { ordemMapa = ordemMapa === o.dataset.ordem ? `-${o.dataset.ordem}` : o.dataset.ordem as string; void render(ctx); }
  });
  $('t-ocup').addEventListener('click', (x) => {
    const b = (x.target as HTMLElement).closest('button[data-ocup]') as HTMLButtonElement | null;
    if (b) { e().ocup = b.dataset.ocup as string; e().tema = 'quem'; void render(ctx); $('mapa-titulo').scrollIntoView({ behavior: 'smooth' }); }
  });
  document.querySelectorAll<HTMLAnchorElement>('a[data-link]').forEach((a) => { a.href = `${BASE}${a.dataset.link}`; });
}
let ordemMapa = '-p';

// ---------------------------------------------------------------- dados do recorte
function recorte(e: Estado): string {
  if (e.ocup !== 'tot') return e.ocup;
  return e.setor !== 'tot' ? `setor:${e.setor}` : 'tot';
}
async function fonteContagem(per: string, rec: string): Promise<{ t: Tabela | null; chave: (geo: string) => Record<string, string> }> {
  if (rec.startsWith('gg:') || rec.startsWith('sp:')) {
    return { t: await tabela(`ocupacoes/${per}/rec/${seguro(rec)}.json`), chave: (geo) => ({ geo }) };
  }
  return { t: await tabela(`quem/${per}.json`), chave: (geo) => ({ geo, rec }) };
}
function descRecorte(ctx: Ctx): string {
  const e = ctx.e; const partes = [];
  if (e.setor !== 'tot') partes.push(`setor: ${rotSetor(ctx, e.setor)}`);
  if (e.ocup !== 'tot') partes.push(`ocupação: ${rotuloOcup(ctx, e.ocup)}`);
  return partes.length ? partes.join('; ') : 'todos os setores e ocupações';
}
const grupoAtual = (ctx: Ctx) => dimAtual(ctx).grupos.find((g) => g.id === ctx.e.grp)!;

// ---------------------------------------------------------------- render
let renderizando = 0;
async function render(ctx: Ctx) {
  const id = ++renderizando;
  normalizar(ctx);
  if (!ctx.ficha) gravarURL(ctx.e, ctx.padrao);
  sincronizarControles(ctx);
  const e = ctx.e;
  const rotPer = rotuloPeriodo(e.per, true);
  $('contexto').textContent = ctx.disponivel
    ? `Mostrando: ${nomeGeo(ctx, e.geo)} · ${rotPer} · ${dimAtual(ctx).rotulo}: ${grupoAtual(ctx).rotulo} · ${descRecorte(ctx)}.`
    : '';
  $('nota-rodape').textContent = ctx.disponivel
    ? `Fonte: Novo Caged (MTE/PDET), admissões com ajustes de declarações fora do prazo e exclusões. Células com menos de ${ctx.meta.sigilo.minimo_contagem} admissões e medianas com menos de ${ctx.meta.sigilo.minimo_mediana} salários válidos não são divulgadas. Salários em reais de ${ctx.per ? rotuloMes(ctx.per.mes_base_ipca) : '—'} (IPCA).`
    : '';
  if (!ctx.disponivel) { await pintarIndisponivel(ctx); return; }
  await renderMapa(ctx, id);
  if (id !== renderizando) return;
  await renderResumo(ctx);
  if (e.tema === 'quem') await renderQuem(ctx);
  if (e.tema === 'ocup') await renderOcup(ctx);
  if (e.tema === 'sal') await renderSal(ctx);
  document.body.dataset.pronto = '1';
}

async function pintarIndisponivel(ctx: Ctx) {
  if (ctx.mapa1) {
    const vals = new Map<string, Valor>(ctx.geo!.features.map((f) => [f.properties.cd, { situacao: 'indisponivel', v: null }]));
    await ctx.mapa1.pintar(vals, [], (cd) => `<b>${esc(nomeGeo(ctx, cd))}</b><br>Dado indisponível`, 'Mapa do Piauí: dados indisponíveis');
  }
  legenda([], true);
  $('mapa-sub').textContent = 'Dado indisponível: os agregados do Novo Caged ainda não foram publicados.';
  document.body.dataset.pronto = '1';
}

function legenda(cortes: number[], soIndisp = false) {
  const it = (cls: string, cor: string | null, txt: string) =>
    `<span class="item"><span class="amostra ${cls}" style="${cor ? `background:${cor}` : ''}"></span>${txt}</span>`;
  const faixas: string[] = [];
  if (!soIndisp) {
    const lim = [0, ...cortes];
    lim.forEach((c, i) => {
      const prox = lim[i + 1];
      faixas.push(it('', RAMPA[i], prox === undefined ? `acima de ${fmtPct(c)}` : i === 0 ? `até ${fmtPct(prox)}` : `${fmtPct(c)} a ${fmtPct(prox)}`));
    });
    faixas.push(it('', COR_ZERO, 'zero'));
    faixas.push(it('suprimido', null, 'suprimido (célula pequena)'));
  }
  faixas.push(it('indisponivel', null, 'dado indisponível'));
  $('legenda').innerHTML = faixas.join('');
}

let ultimoMapa: { linhas: { cd: string; v: Valor }[] } = { linhas: [] };

async function valoresMapa(ctx: Ctx, per: string) {
  const e = ctx.e; const rec = recorte(e);
  const { t, chave } = await fonteContagem(per, rec);
  const vals = new Map<string, Valor>();
  for (const m of ctx.muns) vals.set(m.codigo_ibge, participacao(t, chave(m.codigo_ibge), e.dim, e.grp));
  return { vals, t, chave };
}

async function renderMapa(ctx: Ctx, id: number) {
  const e = ctx.e; const g = grupoAtual(ctx);
  const ant = e.mapa2 ? anterior(ctx) : null;
  const a = await valoresMapa(ctx, e.per);
  const b = ant ? await valoresMapa(ctx, ant) : null;
  if (id !== renderizando) return;
  const todos = [...a.vals.values(), ...(b ? b.vals.values() : [])].filter((v) => v.situacao === 'ok').map((v) => v.v as number);
  const cortes = cortesQuantis(todos);
  $('mapa-titulo').textContent = `Participação de ${g.rotulo.toLowerCase()} nas admissões (%), por município`;
  $('mapa-sub').textContent = `${rotuloPeriodo(e.per, true)} · ${descRecorte(ctx)} · % das admissões do recorte em cada município.${b ? ' Os dois mapas usam a mesma escala.' : ''}`;
  $('mapa1-rot').textContent = b ? rotuloPeriodo(e.per) : '';
  const tip = (vals: Map<string, Valor>) => (cd: string, v: Valor) => `<b>${esc(nomeGeo(ctx, cd))}</b><br>` +
    `Participação: ${descrever(v, (x) => fmtPct(x))}<br>Admissões do grupo: ${v.situacao === 'ok' || v.situacao === 'zero' ? fmtInt(v.n ?? 0) : '—'}<br>` +
    `Admissões no recorte (denominador): ${v.den === undefined || v.den === null ? (v.situacao === 'zero' ? '0' : '—') : fmtInt(v.den)}` + (vals ? '' : '');
  if (ctx.mapa1) await ctx.mapa1.pintar(a.vals, cortes, tip(a.vals), `Mapa: participação de ${g.rotulo} nas admissões, ${rotuloPeriodo(e.per, true)}`);
  const caixa2 = $('caixa-mapa2');
  if (b && ctx.geo) {
    caixa2.hidden = false; $('mapas').classList.add('duplo');
    $('mapa2-rot').textContent = rotuloPeriodo(ant!);
    if (!ctx.mapa2) ctx.mapa2 = new Mapa($('mapa2'), ctx.geo, 'Mapa do período anterior', (cd) => selecionarGeo(ctx, cd));
    await ctx.mapa2.pintar(b.vals, cortes, tip(b.vals), `Mapa: participação de ${g.rotulo}, ${rotuloPeriodo(ant!, true)}`);
    ctx.mapa2.redimensionar();
  } else {
    caixa2.hidden = true; $('mapas').classList.remove('duplo');
    if (ctx.mapa2) { ctx.mapa2.remover(); ctx.mapa2 = undefined; }
  }
  ctx.mapa1?.redimensionar();
  const sel = [e.geo, ...e.cmp].flatMap((c) => (c.startsWith('td:') && ctx.terr
    ? Object.entries(ctx.terr.mun).filter(([, t]) => `td:${t}` === c).map(([m]) => m) : [c])).filter((c) => c !== '22');
  await ctx.mapa1?.selecionar(sel); await ctx.mapa2?.selecionar(sel);
  legenda(cortes);
  ultimoMapa = { linhas: ctx.muns.map((m) => ({ cd: m.codigo_ibge, v: a.vals.get(m.codigo_ibge)! })) };
  tabelaMapa(ctx);
  const uf = participacao(a.t, a.chave('22'), e.dim, e.grp);
  ctx.csv.mapa = () => ({
    nome: `participacao_${e.dim}_${e.grp}_${e.per}_${seguro(recorte(e))}.csv`,
    linhas: [['codigo_ibge', 'territorio', 'periodo', 'recorte', 'dimensao', 'grupo', 'admissoes_grupo', 'admissoes_recorte_denominador', 'participacao_percentual', 'situacao', 'unidade', 'fonte'],
      ...[{ cd: '22', v: uf }, ...ultimoMapa.linhas].map(({ cd, v }) => [cd, nomeGeo(ctx, cd), rotuloPeriodo(e.per), descRecorte(ctx), dimAtual(ctx).rotulo, g.rotulo,
        v.situacao === 'ok' || v.situacao === 'zero' ? (v.n ?? 0) : null, v.den ?? (v.situacao === 'zero' ? 0 : null),
        v.situacao === 'ok' || (v.situacao === 'zero' && v.v === 0) ? Number(((v.v as number) * 100).toFixed(2)) : null,
        TEXTO_SITUACAO[v.situacao], '% das admissões', 'Novo Caged (MTE/PDET)'])],
  });
}

function tabelaMapa(ctx: Ctx) {
  const ord = ordemMapa.replace('-', ''); const desc = ordemMapa.startsWith('-');
  const chave = (x: { cd: string; v: Valor }) => ord === 'nome' ? semAcento(nomeGeo(ctx, x.cd)) : ord === 'd' ? (x.v.den ?? -1) : (x.v.situacao === 'ok' || x.v.v === 0 ? (x.v.v as number) : -1);
  const linhas = [...ultimoMapa.linhas].sort((a, b) => {
    const ka = chave(a), kb = chave(b); const r = ka < kb ? -1 : ka > kb ? 1 : 0; return desc ? -r : r;
  });
  const th = (k: string, txt: string, num = false) => {
    const atual = ord === k ? (desc ? 'descending' : 'ascending') : 'none';
    return `<th scope="col" class="${num ? 'num' : ''}" aria-sort="${atual}"><button type="button" data-ordem="${k}">${txt}</button></th>`;
  };
  $('t-mapa').innerHTML = `<caption>Participação de ${esc(grupoAtual(ctx).rotulo.toLowerCase())} nas admissões, ${esc(rotuloPeriodo(ctx.e.per, true))} (${esc(descRecorte(ctx))})</caption>
    <thead><tr>${th('nome', 'Município')}${th('d', 'Admissões no recorte (denominador)', true)}<th scope="col" class="num">Admissões do grupo</th>${th('p', 'Participação (%)', true)}<th scope="col">Situação</th><th scope="col"><span class="vh">Ação</span></th></tr></thead>
    <tbody>${linhas.map(({ cd, v }) => `<tr><th scope="row">${esc(nomeGeo(ctx, cd))}</th><td class="num">${v.den === undefined || v.den === null ? (v.situacao === 'zero' ? '0' : '—') : fmtInt(v.den)}</td>
      <td class="num">${v.situacao === 'ok' || v.situacao === 'zero' ? fmtInt(v.n ?? 0) : '—'}</td><td class="num">${v.situacao === 'ok' ? fmtPct(v.v) : v.v === 0 ? fmtPct(0) : '—'}</td>
      <td class="st-${v.situacao}">${v.situacao === 'zero' && v.v !== 0 ? 'sem admissões' : TEXTO_SITUACAO[v.situacao]}</td>
      <td><button type="button" class="botao" data-geo="${cd}" aria-label="Selecionar ${esc(nomeGeo(ctx, cd))}">Selecionar</button></td></tr>`).join('')}</tbody>`;
}

async function renderResumo(ctx: Ctx) {
  const e = ctx.e; const d = dimAtual(ctx); const g = grupoAtual(ctx); const rec = recorte(e);
  const { t, chave } = await fonteContagem(e.per, rec);
  const sal = await tabela(`salario/${e.per}.json`);
  const ign = d.grupos.find((x) => x.ignorado);
  const geos = [e.geo, ...e.cmp];
  if (e.geo !== '22') geos.push('22');
  $('resumo-titulo').textContent = `Resumo territorial — ${nomeGeo(ctx, e.geo)}`;
  $('resumo-sub').textContent = `${rotuloPeriodo(e.per, true)} · ${descRecorte(ctx)}`;
  const linhas = geos.map((geo) => {
    const p = participacao(t, chave(geo), e.dim, e.grp);
    const pi = ign ? participacao(t, chave(geo), e.dim, ign.id) : null;
    const tot = contagem(t, { ...chave(geo), dim: '_all', grp: '_total' });
    const md = mediana(sal, { geo, rec, jornada: e.jor, dim: e.dim, grp: e.grp }, p);
    return { geo, p, pi, tot, md };
  });
  const mesBase = ctx.per ? rotuloMes(ctx.per.mes_base_ipca) : '—';
  $('resumo').innerHTML = linhas.map((l, i) => `<section class="resumo-geo${i === 0 ? ' principal' : ''}" aria-label="${esc(nomeGeo(ctx, l.geo))}">
      <h4>${esc(nomeGeo(ctx, l.geo))}${i === 0 ? '' : l.geo === '22' ? ' <small>(referência)</small>' : ' <small>(comparação)</small>'}</h4>
      <dl>
        <dt>Participação de ${esc(g.rotulo.toLowerCase())} nas admissões</dt><dd class="${i === 0 ? 'grande' : ''}">${descrever(l.p, (x) => fmtPct(x))}</dd>
        <dt>Admissões do grupo / denominador</dt><dd>${l.p.situacao === 'suprimido' ? 'suprimido' : fmtInt(l.p.n ?? (l.p.situacao === 'zero' ? 0 : null))} / ${descrever(l.tot, fmtInt)}</dd>
        <dt>Informação ignorada (${esc(d.rotulo.toLowerCase())})</dt><dd>${l.pi ? descrever(l.pi, (x) => fmtPct(x)) : '—'}</dd>
        <dt>Mediana real do salário de entrada do grupo (R$ de ${mesBase})</dt><dd>${descrever(l.md, fmtReal)}${l.md.situacao === 'ok' ? ` <small>(n = ${fmtInt(l.md.n)})</small>` : ''}</dd>
      </dl></section>`).join('') +
    `<p class="nota">Participação = admissões do grupo ÷ todas as admissões do recorte, incluindo as de informação ignorada. Mediana com jornada: ${e.jor === 'integral' ? '40 a 44 h semanais' : 'todas'}; n = salários válidos.</p>`;
}

async function renderQuem(ctx: Ctx) {
  const e = ctx.e; const d = dimAtual(ctx); const g = grupoAtual(ctx); const rec = recorte(e);
  const { t, chave } = await fonteContagem(e.per, rec);
  const geos = [e.geo, ...e.cmp]; if (e.geo !== '22') geos.push('22');
  const linhas: LinhaComp[] = geos.map((geo) => {
    const tot = contagem(t, { ...chave(geo), dim: '_all', grp: '_total' });
    return {
      rotulo: nomeGeo(ctx, geo), den: tot.situacao === 'ok' ? tot.v : tot.situacao === 'zero' ? 0 : null,
      partes: d.grupos.map((gr) => {
        const p = participacao(t, chave(geo), e.dim, gr.id);
        return { grupo: gr.id, rotulo: gr.rotulo, cor: gr.cor, v: p.situacao === 'ok' || p.v === 0 ? p.v : null, n: p.n ?? null, sup: p.situacao === 'suprimido' };
      }),
    };
  });
  $('comp-titulo').textContent = `Composição das admissões por ${d.rotulo.toLowerCase()} (%)`;
  $('comp-sub').textContent = `${rotuloPeriodo(e.per, true)} · ${descRecorte(ctx)} · n = admissões no recorte (denominador de cada barra).`;
  ctx.g.comp.el.style.height = `${110 + 64 * linhas.length}px`;
  if (linhas.every((l) => !l.den)) ctx.g.comp.limpar('Sem admissões divulgáveis neste recorte (zero ou suprimido).');
  else composicao(ctx.g.comp, linhas, `Composição das admissões por ${d.rotulo} em ${geos.map((x) => nomeGeo(ctx, x)).join(', ')}`);
  ctx.csv.comp = () => ({
    nome: `composicao_${e.dim}_${e.per}_${seguro(rec)}.csv`,
    linhas: [['territorio', 'periodo', 'recorte', 'dimensao', 'grupo', 'admissoes_grupo', 'admissoes_recorte_denominador', 'participacao_percentual', 'situacao'],
      ...linhas.flatMap((l) => l.partes.map((p) => [l.rotulo, rotuloPeriodo(e.per), descRecorte(ctx), d.rotulo, p.rotulo,
        p.sup ? null : p.n ?? 0, l.den, p.v === null ? null : Number((p.v * 100).toFixed(2)), p.sup ? 'suprimido' : l.den === null ? 'suprimido' : 'divulgado']))],
  });
  // série mensal
  $('serie-titulo').textContent = `Participação de ${g.rotulo.toLowerCase()} nas admissões, mês a mês (%)`;
  if (e.ocup !== 'tot') {
    $('serie-sub').textContent = ''; ctx.g.serie.limpar('A série mensal não é cruzada com ocupação na base agregada. Limpe o filtro de ocupação para ver a série.');
    return;
  }
  const meses = (ctx.per?.periodos ?? []).filter((p) => p.startsWith('m'));
  const cores = ['#1f4e5a', '#a8344f', '#b67e00', '#4a67c9'];
  const series = await Promise.all(geos.map(async (geo, i) => {
    const s = await tabela(`serie/${seguro(geo)}.json`);
    return { nome: nomeGeo(ctx, geo), cor: cores[i % cores.length], valores: meses.map((m) => {
      const p = participacao(s, { periodo: m, rec }, e.dim, e.grp);
      return p.situacao === 'ok' || p.v === 0 ? p.v : null;
    }) };
  }));
  $('serie-sub').textContent = `${rotuloPeriodo(meses[0] ?? 'm000001')} a ${rotuloPeriodo(meses[meses.length - 1] ?? 'm000001')} · ${descRecorte(ctx)} · pontos ausentes: suprimido ou sem admissões.`;
  serieMensal(ctx.g.serie, meses.map((m) => rotuloPeriodo(m)), series, `Série mensal da participação de ${g.rotulo}`);
}

async function renderOcup(ctx: Ctx) {
  const e = ctx.e; const g = grupoAtual(ctx);
  const ant = anterior(ctx);
  const [ta, tb] = await Promise.all([tabela(`ocupacoes/${e.per}/geo/${seguro(e.geo)}.json`), ant ? tabela(`ocupacoes/${ant}/geo/${seguro(e.geo)}.json`) : Promise.resolve(null)]);
  const recs = [...new Set([...(ta?.distintos('rec') ?? []), ...(tb?.distintos('rec') ?? [])])].filter((r) => r.startsWith(`${e.nivel}:`));
  const linhas: (Haltere & { rec: string; sa: string; sb: string })[] = recs.map((rec) => {
    const a = participacao(ta, { rec }, e.dim, e.grp);
    const b = tb ? participacao(tb, { rec }, e.dim, e.grp) : { situacao: 'indisponivel', v: null } as Valor;
    return { rec, rotulo: rotuloOcup(ctx, rec), depois: a.situacao === 'ok' || a.v === 0 ? a.v : null, antes: b.situacao === 'ok' || b.v === 0 ? b.v : null,
      nDepois: a.n ?? null, nAntes: b.n ?? null, denDepois: a.den ?? null, denAntes: b.den ?? null, sa: a.situacao, sb: b.situacao };
  });
  const varr = (l: Haltere) => (l.antes !== null && l.depois !== null ? l.depois - l.antes : -Infinity);
  linhas.sort((x, y) => varr(y) - varr(x) || x.rotulo.localeCompare(y.rotulo));
  const graf = linhas.filter((l) => l.antes !== null || l.depois !== null).slice(0, e.nivel === 'sp' ? 20 : 12);
  $('ocup-titulo').textContent = `Participação de ${g.rotulo.toLowerCase()} nas admissões de cada ocupação (%)`;
  $('ocup-sub').textContent = `${nomeGeo(ctx, e.geo)} · ${rotuloPeriodo(e.per)} comparado a ${ant ? rotuloPeriodo(ant) : '— (período anterior indisponível)'}. ` +
    `Ordenado pela variação em pontos percentuais.${e.nivel === 'sp' ? ' Gráfico mostra até 20 subgrupos; a tabela traz todos.' : ''} Comparação dentro da mesma ocupação.`;
  if (!graf.length) ctx.g.ocup.limpar('Sem ocupações com dados divulgáveis para este território e grupo.');
  else halteres(ctx.g.ocup, graf, ant ? rotuloPeriodo(ant) : 'anterior', rotuloPeriodo(e.per), '#a8344f', `Participação de ${g.rotulo} por ocupação`);
  const sit = (s: string) => (s === 'zero' ? 'zero' : TEXTO_SITUACAO[s as keyof typeof TEXTO_SITUACAO] ?? s);
  $('t-ocup').innerHTML = `<caption>Participação de ${esc(g.rotulo.toLowerCase())} por ocupação — ${esc(nomeGeo(ctx, e.geo))}</caption>
    <thead><tr><th scope="col">Ocupação</th><th scope="col" class="num">${esc(ant ? rotuloPeriodo(ant) : 'Anterior')}: participação</th><th scope="col" class="num">grupo / denominador</th>
    <th scope="col" class="num">${esc(rotuloPeriodo(e.per))}: participação</th><th scope="col" class="num">grupo / denominador</th><th scope="col" class="num">Variação</th><th scope="col"><span class="vh">Ação</span></th></tr></thead>
    <tbody>${linhas.map((l) => `<tr><th scope="row">${esc(l.rotulo)}</th>
      <td class="num">${l.antes === null ? sit(l.sb) : fmtPct(l.antes)}</td><td class="num">${fmtInt(l.nAntes)} / ${fmtInt(l.denAntes)}</td>
      <td class="num">${l.depois === null ? sit(l.sa) : fmtPct(l.depois)}</td><td class="num">${fmtInt(l.nDepois)} / ${fmtInt(l.denDepois)}</td>
      <td class="num">${l.antes !== null && l.depois !== null ? fmtPP((l.depois - l.antes) * 100) : '—'}</td>
      <td>${e.nivel === 'gg' ? `<button type="button" class="botao" data-ocup="${l.rec}">Ver no mapa</button>` : ''}</td></tr>`).join('')}</tbody>`;
  ctx.csv.ocup = () => ({
    nome: `ocupacoes_${e.dim}_${e.grp}_${seguro(e.geo)}_${e.per}.csv`,
    linhas: [['territorio', 'ocupacao', 'grupo', 'periodo_anterior', 'participacao_anterior_percentual', 'admissoes_grupo_anterior', 'denominador_anterior', 'situacao_anterior',
      'periodo_atual', 'participacao_atual_percentual', 'admissoes_grupo_atual', 'denominador_atual', 'situacao_atual', 'variacao_pontos_percentuais'],
      ...linhas.map((l) => [nomeGeo(ctx, e.geo), l.rotulo, g.rotulo, ant ? rotuloPeriodo(ant) : null, l.antes === null ? null : Number((l.antes * 100).toFixed(2)), l.nAntes, l.denAntes, sit(l.sb),
        rotuloPeriodo(e.per), l.depois === null ? null : Number((l.depois * 100).toFixed(2)), l.nDepois, l.denDepois, sit(l.sa),
        l.antes !== null && l.depois !== null ? Number(((l.depois - l.antes) * 100).toFixed(2)) : null])],
  });
}

async function renderSal(ctx: Ctx) {
  const e = ctx.e; const d = dimAtual(ctx);
  const sal = await tabela(`salario/${e.per}.json`);
  const mensal = e.per.startsWith('m');
  const unidade = `R$ de ${ctx.per ? rotuloMes(ctx.per.mes_base_ipca) : '—'} (mediana mensal)`;
  let recs: string[];
  if (e.setor !== 'tot') recs = [`setor:${e.setor}`];
  else if (mensal) recs = ['tot'];
  else {
    const todas = sal?.distintos('rec') ?? [];
    recs = ['tot', ...todas.filter((r) => r.startsWith(`${e.nivel}:`)).sort()];
    if (e.ocup !== 'tot' && !recs.includes(e.ocup)) recs.push(e.ocup);
  }
  const cats = recs.map((r) => (r === 'tot' ? 'Todas as ocupações (diferença bruta)' : r.startsWith('setor:') ? `${rotSetor(ctx, e.setor)} — todas as ocupações (bruta)` : rotuloOcup(ctx, r)));
  const pontos: (PontoSal & { rec: string; situacao: string; medTot: number | null })[] = [];
  const { t: tq } = await fonteContagem(e.per, 'tot');
  recs.forEach((rec, i) => {
    const tot = mediana(sal, { geo: e.geo, rec, jornada: e.jor, dim: '_all', grp: '_total' }, { situacao: 'ok', v: 1 });
    for (const gr of d.grupos) {
      if (gr.ignorado) continue;
      const ref = rec === 'tot' ? contagem(tq, { geo: e.geo, rec: 'tot', dim: e.dim, grp: gr.id }) : { situacao: 'ok', v: 1 } as Valor;
      const m = mediana(sal, { geo: e.geo, rec, jornada: e.jor, dim: e.dim, grp: gr.id }, ref);
      pontos.push({ categoria: cats[i], grupo: gr.id, rotulo: gr.rotulo, cor: gr.cor, med: m.situacao === 'ok' ? m.v : null, ns: m.n ?? null, rec, situacao: m.situacao, medTot: tot.v });
    }
  });
  const comDado = cats.filter((c) => pontos.some((p) => p.categoria === c && p.med !== null));
  $('sal-sub').textContent = `${nomeGeo(ctx, e.geo)} · ${rotuloPeriodo(e.per, true)} · jornada: ${e.jor === 'integral' ? '40 a 44 h semanais (recorte comparável)' : 'todas'} · ` +
    `unidade: ${unidade}. Só aparecem medianas com pelo menos ${ctx.meta.sigilo.minimo_mediana} salários válidos.` +
    (mensal ? ' Na visão mensal só há a comparação bruta; escolha um período de 12 meses para ver por ocupação.' : '') +
    (e.setor !== 'tot' ? ' Setor e ocupação não são cruzados: com setor selecionado, só a comparação bruta do setor.' : '');
  const grupos = d.grupos.filter((x) => !x.ignorado);
  if (!comDado.length) ctx.g.sal.limpar('Nenhuma mediana divulgável neste recorte (menos salários válidos que o mínimo).');
  else pontosSalario(ctx.g.sal, comDado, grupos, pontos.filter((p) => comDado.includes(p.categoria)), `Medianas reais de salário de entrada por ${d.rotulo}`, unidade);
  $('t-sal').innerHTML = `<caption>Mediana real do salário de entrada por ${esc(d.rotulo.toLowerCase())} — ${esc(nomeGeo(ctx, e.geo))} (${esc(unidade)})</caption>
    <thead><tr><th scope="col">Recorte</th><th scope="col">Grupo</th><th scope="col" class="num">Mediana real</th><th scope="col" class="num">Salários válidos (n)</th>
    <th scope="col" class="num">Mediana de todos no recorte</th><th scope="col">Situação</th></tr></thead>
    <tbody>${pontos.map((p) => `<tr><th scope="row">${esc(p.categoria)}</th><td>${esc(p.rotulo)}</td><td class="num">${fmtReal(p.med)}</td><td class="num">${fmtInt(p.ns)}</td>
      <td class="num">${fmtReal(p.medTot)}</td><td class="st-${p.situacao}">${p.situacao === 'suprimido' ? `não divulgada (n &lt; ${ctx.meta.sigilo.minimo_mediana} ou célula suprimida)` : TEXTO_SITUACAO[p.situacao as keyof typeof TEXTO_SITUACAO]}</td></tr>`).join('')}</tbody>`;
  ctx.csv.sal = () => ({
    nome: `salario_${e.dim}_${seguro(e.geo)}_${e.per}_${e.jor}.csv`,
    linhas: [['territorio', 'periodo', 'jornada', 'recorte', 'tipo_de_comparacao', 'dimensao', 'grupo', 'mediana_real_reais', 'salarios_validos_n', 'mediana_todos_no_recorte', 'mes_base_ipca', 'situacao'],
      ...pontos.map((p) => [nomeGeo(ctx, e.geo), rotuloPeriodo(e.per), e.jor === 'integral' ? '40 a 44 h' : 'todas', p.categoria,
        p.rec === 'tot' || p.rec.startsWith('setor:') ? 'diferença bruta' : 'dentro da mesma ocupação', d.rotulo, p.rotulo, p.med, p.ns, p.medTot,
        ctx.per ? String(ctx.per.mes_base_ipca) : null, p.situacao === 'ok' ? 'divulgado' : p.situacao === 'zero' ? 'sem admissões' : 'não divulgada'])],
  });
}
