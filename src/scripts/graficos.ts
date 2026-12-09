// Gráficos com Apache ECharts (importação modular).
import * as echarts from 'echarts/core';
import { BarChart, LineChart, ScatterChart, CustomChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, AriaComponent, MarkLineComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { fmtInt, fmtPct, fmtReal, fmtPP } from './dados';

echarts.use([BarChart, LineChart, ScatterChart, CustomChart, GridComponent, TooltipComponent, LegendComponent,
  AriaComponent, MarkLineComponent, CanvasRenderer]);

const TEXTO = '#25292d', TEXTO2 = '#5a6168', GRADE = '#e7eaed';
const FONTE = "'Source Sans 3', system-ui, sans-serif";
const base = {
  textStyle: { fontFamily: FONTE, color: TEXTO },
  aria: { enabled: true },
  animation: false,
  tooltip: { confine: true, backgroundColor: '#fff', borderColor: '#b9c0c6', textStyle: { color: TEXTO, fontSize: 13 } },
};
const eixoValor = (fmt: (v: number) => string) => ({
  type: 'value' as const, axisLabel: { color: TEXTO2, formatter: fmt }, splitLine: { lineStyle: { color: GRADE } },
  axisLine: { show: false },
});

export class Grafico {
  chart: echarts.ECharts;
  constructor(public el: HTMLElement) {
    this.chart = echarts.init(el, undefined, { renderer: 'canvas' });
    new ResizeObserver(() => this.chart.resize()).observe(el);
  }
  png() { return this.chart.getDataURL({ pixelRatio: 2, backgroundColor: '#ffffff', type: 'png' }); }
  limpar(msg: string) {
    this.chart.clear();
    this.chart.setOption({ ...base, title: undefined, graphic: undefined });
    this.el.setAttribute('data-vazio', msg);
    this.chart.setOption({ graphic: [{ type: 'text', left: 'center', top: 'middle', style: { text: msg, fill: TEXTO2, fontSize: 14, width: 420, overflow: 'break' } }] } as never);
  }
}

export interface Parte { grupo: string; rotulo: string; cor: string; v: number | null; n: number | null; sup: boolean }
export interface LinhaComp { rotulo: string; den: number | null; partes: Parte[] }

/** Barras 100% empilhadas da composição das admissões, uma barra por território. */
export function composicao(g: Grafico, linhas: LinhaComp[], descricao: string) {
  g.el.removeAttribute('data-vazio');
  const grupos = linhas[0]?.partes ?? [];
  const cats = linhas.map((l) => `${l.rotulo}\n(n = ${l.den === null ? 'suprimido' : fmtInt(l.den)})`);
  const series: object[] = grupos.map((gr, i) => ({
    type: 'bar', name: gr.rotulo, stack: 'c', barWidth: 22, itemStyle: { color: gr.cor, borderColor: '#fff', borderWidth: 1 },
    label: { show: true, position: 'inside', color: '#fff', fontWeight: 600,
      formatter: (p: { value: number }) => (p.value >= 0.08 ? fmtPct(p.value, 0) : '') },
    data: linhas.map((l) => ({ value: l.partes[i].v ?? 0, n: l.partes[i].n, sup: l.partes[i].sup })),
  }));
  series.push({
    type: 'bar', name: 'Suprimido (célula pequena)', stack: 'c', barWidth: 22,
    itemStyle: { color: '#d5d8dc', decal: { symbol: 'rect', dashArrayX: [1, 0], dashArrayY: [2, 3], rotation: Math.PI / 4, color: '#8a9096' } },
    data: linhas.map((l) => {
      const conhecido = l.partes.reduce((s, p) => s + (p.v ?? 0), 0);
      return l.den === null ? 0 : Math.max(0, 1 - conhecido);
    }),
  });
  g.chart.setOption({
    ...base, aria: { enabled: true, label: { description: descricao } },
    legend: { top: 0, left: 0, textStyle: { color: TEXTO }, itemWidth: 14, itemHeight: 10 },
    grid: { left: 8, right: 16, top: 56, bottom: 8, containLabel: true },
    xAxis: { ...eixoValor((v) => fmtPct(v, 0)), max: 1 },
    yAxis: { type: 'category', data: cats, inverse: true, axisLabel: { color: TEXTO, lineHeight: 16 }, axisTick: { show: false } },
    tooltip: { ...base.tooltip, trigger: 'item', formatter: (p: { seriesName: string; value: number; data: { n?: number | null; sup?: boolean } | number; name: string }) => {
      const d = typeof p.data === 'object' ? p.data : { n: undefined };
      if (p.seriesName.startsWith('Suprimido')) return `${p.name.split('\n')[0]}<br>Grupos suprimidos somam ${fmtPct(p.value)}`;
      return `<b>${p.seriesName}</b><br>${p.name.split('\n')[0]}<br>Participação: ${d && 'sup' in d && d.sup ? 'suprimida' : fmtPct(p.value)}<br>Admissões do grupo: ${d && 'sup' in d && d.sup ? 'suprimido' : fmtInt(d?.n ?? null)}`;
    } },
    series,
  }, true);
}

/** Linha mensal da participação do grupo, uma série por território. */
export function serieMensal(g: Grafico, meses: string[], series: { nome: string; cor: string; valores: (number | null)[] }[], descricao: string) {
  g.el.removeAttribute('data-vazio');
  g.chart.setOption({
    ...base, aria: { enabled: true, label: { description: descricao } },
    legend: series.length > 1 ? { top: 0, left: 0 } : undefined,
    grid: { left: 8, right: 24, top: series.length > 1 ? 40 : 16, bottom: 8, containLabel: true },
    xAxis: { type: 'category', data: meses, axisLabel: { color: TEXTO2 }, axisTick: { show: false } },
    yAxis: eixoValor((v) => fmtPct(v, 0)),
    tooltip: { ...base.tooltip, trigger: 'axis', valueFormatter: (v: number | null) => (v === null || v === undefined ? 'suprimido ou sem admissões' : fmtPct(v)) },
    series: series.map((s) => ({ type: 'line', name: s.nome, data: s.valores, connectNulls: false, symbol: 'circle', symbolSize: 8,
      lineStyle: { width: 2, color: s.cor }, itemStyle: { color: s.cor, borderColor: '#fff', borderWidth: 2 } })),
  }, true);
}

export interface Haltere { rotulo: string; antes: number | null; depois: number | null; nAntes: number | null; nDepois: number | null; denAntes: number | null; denDepois: number | null }

/** Halteres: participação no período anterior e atual, por ocupação. */
export function halteres(g: Grafico, linhas: Haltere[], rotAntes: string, rotDepois: string, cor: string, descricao: string) {
  g.el.removeAttribute('data-vazio');
  const cats = linhas.map((l) => l.rotulo);
  const tip = (l: Haltere) => `<b>${l.rotulo}</b><br>${rotAntes}: ${fmtPct(l.antes)} (${fmtInt(l.nAntes)} de ${fmtInt(l.denAntes)})<br>` +
    `${rotDepois}: ${fmtPct(l.depois)} (${fmtInt(l.nDepois)} de ${fmtInt(l.denDepois)})<br>Variação: ${l.antes !== null && l.depois !== null ? fmtPP((l.depois - l.antes) * 100) : '—'}`;
  g.chart.setOption({
    ...base, aria: { enabled: true, label: { description: descricao } },
    legend: { top: 0, left: 0, data: [rotAntes, rotDepois] },
    grid: { left: 8, right: 56, top: 40, bottom: 8, containLabel: true },
    xAxis: eixoValor((v) => fmtPct(v, 0)),
    yAxis: { type: 'category', data: cats, inverse: true, axisLabel: { color: TEXTO, width: 260, overflow: 'truncate' }, axisTick: { show: false } },
    tooltip: { ...base.tooltip, trigger: 'item', formatter: (p: { dataIndex: number }) => tip(linhas[p.dataIndex]) },
    series: [
      { type: 'custom', name: 'ligação', silent: true, renderItem: (_: unknown, api: { value: (i: number) => number; coord: (v: number[]) => number[] }) => {
          const a = api.value(0), b = api.value(1), y = api.value(2);
          if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
          const p1 = api.coord([a, y]), p2 = api.coord([b, y]);
          return { type: 'line', shape: { x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] }, style: { stroke: '#9aa3ab', lineWidth: 2 } };
        }, data: linhas.map((l, i) => [l.antes ?? NaN, l.depois ?? NaN, i]), encode: { x: [0, 1], y: 2 } },
      { type: 'scatter', name: rotAntes, symbolSize: 10, itemStyle: { color: '#ffffff', borderColor: TEXTO2, borderWidth: 2 },
        data: linhas.map((l) => [l.antes, l.rotulo]) },
      { type: 'scatter', name: rotDepois, symbolSize: 11, itemStyle: { color: cor, borderColor: '#fff', borderWidth: 1.5 },
        label: { show: true, position: 'right', color: TEXTO, formatter: (p: { dataIndex: number }) => {
          const l = linhas[p.dataIndex]; return l.antes !== null && l.depois !== null ? fmtPP((l.depois - l.antes) * 100) : ''; } },
        data: linhas.map((l) => [l.depois, l.rotulo]) },
    ],
  }, true);
}

export interface PontoSal { categoria: string; grupo: string; rotulo: string; cor: string; med: number | null; ns: number | null }

/** Gráfico de pontos: medianas reais por grupo dentro de cada ocupação. */
export function pontosSalario(g: Grafico, categorias: string[], grupos: { id: string; rotulo: string; cor: string }[],
  pontos: PontoSal[], descricao: string, unidade: string) {
  g.el.removeAttribute('data-vazio');
  g.chart.setOption({
    ...base, aria: { enabled: true, label: { description: descricao } },
    legend: { top: 0, left: 0 },
    grid: { left: 8, right: 24, top: 40, bottom: 28, containLabel: true },
    xAxis: { ...eixoValor((v) => fmtReal(v)), name: unidade, nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: TEXTO2 }, scale: true },
    yAxis: { type: 'category', data: categorias, inverse: true, axisTick: { show: false },
      axisLabel: { color: TEXTO, width: 260, overflow: 'truncate' } },
    tooltip: { ...base.tooltip, trigger: 'item', formatter: (p: { data: { p: PontoSal } }) =>
      `<b>${p.data.p.rotulo}</b><br>${p.data.p.categoria}<br>Mediana real: ${fmtReal(p.data.p.med)}<br>Salários válidos (n): ${fmtInt(p.data.p.ns)}` },
    series: grupos.map((gr) => ({
      type: 'scatter', name: gr.rotulo, symbolSize: 11, itemStyle: { color: gr.cor, borderColor: '#fff', borderWidth: 1.5 },
      data: pontos.filter((p) => p.grupo === gr.id && p.med !== null).map((p) => ({ value: [p.med, p.categoria], p })),
    })),
  }, true);
}
