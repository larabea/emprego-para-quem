// Carregamento dos agregados estáticos e regras de leitura das células.
// Situações possíveis de um valor: 'ok', 'zero', 'suprimido', 'indisponivel'.

export type Situacao = 'ok' | 'zero' | 'suprimido' | 'indisponivel';
export interface Valor { situacao: Situacao; v: number | null; n?: number | null; den?: number | null }

export interface Grupo { id: string; rotulo: string; cor: string; ignorado: boolean }
export interface Dimensao { id: string; rotulo: string; grupos: Grupo[] }
export interface Meta {
  dimensoes: Dimensao[];
  setores: { id: string; rotulo: string; secoes: string[] }[];
  cbo_grandes_grupos: { id: string; rotulo: string }[];
  cbo_subgrupos_rotulos: Record<string, string>;
  sigilo: { minimo_contagem: number; minimo_mediana: number };
  salario: { minimo_sm: number; maximo_sm: number };
  jornada: { integral_min_h: number; integral_max_h: number };
}
export interface Municipio { codigo_ibge: string; nome: string }
export interface Periodos { periodos: string[]; janelas: string[]; mes_base_ipca: number; competencia_mais_recente: number }
export interface Manifesto {
  sintetico: boolean;
  competencia_mais_recente: number | null;
  ultima_coleta_bem_sucedida: string | null;
  modulos: Record<string, { status: string; mensagem?: string; como_habilitar?: string; data_coleta?: string; data_geracao?: string }>;
}

const BASE: string = (window as unknown as { __BASE__: string }).__BASE__ || '/';
export const urlDados = (rel: string) => `${BASE}data/${rel}`;
export const seguro = (s: string) => s.replace(/:/g, '-');

const cache = new Map<string, Promise<unknown>>();
export function obter<T>(rel: string, opcional = false): Promise<T | null> {
  if (!cache.has(rel)) {
    cache.set(rel, fetch(urlDados(rel), { cache: 'no-cache' }).then(async (r) => {
      if (!r.ok) { if (opcional) return null; throw new Error(`${rel}: HTTP ${r.status}`); }
      return r.json();
    }).catch((e) => { if (opcional) return null; throw e; }));
  }
  return cache.get(rel) as Promise<T | null>;
}

export class Tabela {
  readonly colunas: string[];
  private idx = new Map<string, unknown[]>();
  readonly linhas: unknown[][];
  private chaves: string[];
  constructor(d: { colunas: string[]; linhas: unknown[][] }, valores: string[] = ['n', 'ns', 'med']) {
    this.colunas = d.colunas;
    this.linhas = d.linhas;
    this.chaves = d.colunas.filter((c) => !valores.includes(c));
    const pos = this.chaves.map((c) => d.colunas.indexOf(c));
    for (const l of d.linhas) this.idx.set(pos.map((p) => l[p]).join('|'), l);
  }
  get(chave: Record<string, string>): Record<string, unknown> | null {
    const l = this.idx.get(this.chaves.map((c) => chave[c]).join('|'));
    if (!l) return null;
    return Object.fromEntries(this.colunas.map((c, i) => [c, l[i]]));
  }
  tem(chave: Record<string, string>) { return this.get(chave) !== null; }
  distintos(col: string): string[] {
    const i = this.colunas.indexOf(col);
    return [...new Set(this.linhas.map((l) => String(l[i])))];
  }
}

export async function tabela(rel: string, valores?: string[]): Promise<Tabela | null> {
  const d = await obter<{ colunas: string[]; linhas: unknown[][] }>(rel, true);
  return d ? new Tabela(d, valores) : null;
}

/** Contagem n de uma célula: ausente => zero; nulo => suprimido. */
export function contagem(t: Tabela | null, chave: Record<string, string>): Valor {
  if (!t) return { situacao: 'indisponivel', v: null };
  const r = t.get(chave);
  if (!r) return { situacao: 'zero', v: 0 };
  if (r.n === null) return { situacao: 'suprimido', v: null };
  return { situacao: 'ok', v: r.n as number };
}

/** Participação do grupo nas admissões do recorte (numerador / total). */
export function participacao(t: Tabela | null, base: Record<string, string>, dim: string, grp: string): Valor {
  const tot = contagem(t, { ...base, dim: '_all', grp: '_total' });
  if (tot.situacao === 'indisponivel') return tot;
  if (tot.situacao === 'suprimido') return { situacao: 'suprimido', v: null, den: null };
  if (tot.situacao === 'zero') return { situacao: 'zero', v: null, n: 0, den: 0 };
  const n = contagem(t, { ...base, dim, grp });
  if (n.situacao === 'suprimido') return { situacao: 'suprimido', v: null, den: tot.v };
  const v = (n.v as number) / (tot.v as number);
  return { situacao: v === 0 ? 'zero' : 'ok', v, n: n.v, den: tot.v };
}

/** Mediana publicada; ausente => suprimida (se houve admissões) ou zero. */
export function mediana(t: Tabela | null, chave: Record<string, string>, contagemRef: Valor): Valor {
  if (!t) return { situacao: 'indisponivel', v: null };
  const r = t.get(chave);
  if (r) return { situacao: 'ok', v: r.med as number, n: r.ns as number };
  if (contagemRef.situacao === 'zero') return { situacao: 'zero', v: null, n: 0 };
  return { situacao: 'suprimido', v: null };
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_LONGO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export function rotuloPeriodo(p: string, longo = false): string {
  const a = Number(p.slice(1, 5)); const m = Number(p.slice(5, 7));
  if (p.startsWith('m')) return longo ? `${MESES_LONGO[m - 1]} de ${a}` : `${MESES[m - 1]}/${a}`;
  const im = (m % 12) + 1; const ia = m === 12 ? a : a - 1;
  return `${MESES[im - 1]}/${ia} a ${MESES[m - 1]}/${a}${longo ? ' (acumulado em 12 meses)' : ''}`;
}
export const rotuloMes = (c: number) => `${MESES_LONGO[(c % 100) - 1]} de ${Math.floor(c / 100)}`;

export const fmtPct = (v: number | null | undefined, casas = 1) =>
  v === null || v === undefined ? '—' : `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
export const fmtInt = (v: number | null | undefined) => (v === null || v === undefined ? '—' : v.toLocaleString('pt-BR'));
export const fmtReal = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export const fmtPP = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p.`;

export const TEXTO_SITUACAO: Record<Situacao, string> = {
  ok: 'divulgado', zero: 'zero', suprimido: 'suprimido (célula pequena)', indisponivel: 'dado indisponível',
};
export function descrever(v: Valor, fmt: (x: number) => string): string {
  if (v.situacao === 'ok') return fmt(v.v as number);
  if (v.situacao === 'zero') return v.v === 0 ? fmt(0) : 'sem admissões';
  return TEXTO_SITUACAO[v.situacao];
}
