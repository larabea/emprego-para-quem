// Estado dos filtros, sincronizado com a URL (?tema=...&per=...).
export type Tema = 'quem' | 'ocup' | 'sal';
export interface Estado {
  tema: Tema;
  per: string;      // período: mAAAAMM ou aAAAAMM
  geo: string;      // '22' (Piauí), 'td:<id>' ou código IBGE de 7 dígitos
  dim: string;
  grp: string;
  setor: string;    // 'tot' ou id do grande grupamento
  ocup: string;     // 'tot', 'gg:<d>' ou 'sp:<dd>'
  jor: 'todas' | 'integral';
  cmp: string[];    // até 3 municípios para comparação
  mapa2: boolean;   // mapas lado a lado (12 meses atual x anterior)
  nivel: 'gg' | 'sp';
}

export const PADRAO = (perPadrao: string): Estado => ({
  tema: 'quem', per: perPadrao, geo: '22', dim: 'sexo', grp: 'mulher', setor: 'tot', ocup: 'tot',
  jor: 'todas', cmp: [], mapa2: false, nivel: 'gg',
});

export function lerURL(padrao: Estado): Estado {
  const q = new URLSearchParams(location.search);
  const e = { ...padrao };
  const tema = q.get('tema');
  if (tema === 'quem' || tema === 'ocup' || tema === 'sal') e.tema = tema;
  for (const k of ['per', 'geo', 'dim', 'grp', 'setor', 'ocup'] as const) {
    const v = q.get(k);
    if (v && /^[\w:.-]{1,40}$/.test(v)) e[k] = v;
  }
  if (q.get('jor') === 'integral') e.jor = 'integral';
  if (q.get('nivel') === 'sp') e.nivel = 'sp';
  const cmp = q.get('cmp');
  if (cmp) e.cmp = cmp.split(',').filter((c) => /^\d{7}$/.test(c)).slice(0, 3);
  e.mapa2 = q.get('mapa2') === '1';
  return e;
}

export function paraQuery(e: Estado, padrao: Estado): string {
  const q = new URLSearchParams();
  const campos: (keyof Estado)[] = ['tema', 'per', 'geo', 'dim', 'grp', 'setor', 'ocup', 'jor', 'nivel'];
  for (const k of campos) if (e[k] !== padrao[k]) q.set(k, String(e[k]));
  if (e.cmp.length) q.set('cmp', e.cmp.join(','));
  if (e.mapa2) q.set('mapa2', '1');
  const s = q.toString();
  return s ? `?${s}` : '';
}

export function gravarURL(e: Estado, padrao: Estado) {
  const nova = `${location.pathname}${paraQuery(e, padrao)}`;
  if (nova !== `${location.pathname}${location.search}`) history.replaceState(null, '', nova);
}
