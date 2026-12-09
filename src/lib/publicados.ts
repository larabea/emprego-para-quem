// Leitura, no momento do build, dos dados já publicados em public/data.
// O site é gerado a partir do que está versionado: se uma fonte oficial
// estiver fora do ar, o build usa a última versão válida.
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.resolve(process.cwd(), process.env.EPQ_PUBLIC_DIR || 'public', 'data');

function ler<T>(rel: string, padrao: T): T {
  const p = path.join(RAIZ, rel);
  if (!fs.existsSync(p)) return padrao;
  return JSON.parse(fs.readFileSync(p, 'utf-8')) as T;
}

export interface Modulo {
  status: string;
  fonte?: string;
  url?: string;
  metodo?: string;
  data_coleta?: string;
  data_geracao?: string;
  linhas?: number;
  mensagem?: string;
  como_habilitar?: string;
  competencia_mais_recente?: number;
  mes_base_ipca?: number;
  validacao?: { ok: boolean; regras: { regra: string; ok: boolean; detalhe: string }[] };
  [k: string]: unknown;
}

export interface Manifesto {
  projeto: string;
  sintetico: boolean;
  competencia_mais_recente: number | null;
  ultima_coleta_bem_sucedida: string | null;
  gerado_em: string | null;
  modulos: Record<string, Modulo>;
  lotes: { inicio: string; fim?: string; etapas: string[]; resultado: Record<string, string>; falhas?: string[] }[];
}

export interface Destaque {
  id: string;
  indicador: string;
  territorio: string;
  periodo: string;
  comparacao: string;
  valor: number;
  valor_comparacao: number;
  variacao_pp: number;
  n: number;
  denominador: number;
  n_comparacao: number;
  denominador_comparacao: number;
  unidade: string;
}

export const manifesto = () => ler<Manifesto>('manifest.json', {
  projeto: 'Emprego para Quem?', sintetico: false, competencia_mais_recente: null,
  ultima_coleta_bem_sucedida: null, gerado_em: null, modulos: {}, lotes: [],
});
export const destaques = () => ler<{ competencia: number | null; itens: Destaque[] }>('destaques.json', { competencia: null, itens: [] });

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export function rotuloCompetencia(c: number | null | undefined): string {
  if (!c) return 'não disponível';
  const s = String(c);
  return `${MESES[Number(s.slice(4, 6)) - 1]} de ${s.slice(0, 4)}`;
}
export function dataBR(iso: string | null | undefined): string {
  if (!iso) return 'nunca';
  const d = new Date(iso);
  return d.toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'long', timeStyle: 'short' });
}
export const pct = (v: number, casas = 1) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
export const pp = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p.`;
export const int = (v: number) => v.toLocaleString('pt-BR');
