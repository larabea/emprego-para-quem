// Mapa coroplético desenhado só com os polígonos locais do IBGE
// (sem mapa de fundo, token ou provedor comercial).
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// O MapLibre 6 carrega o worker de um arquivo separado; o Vite o copia e devolve a URL com o subcaminho correto.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

maplibregl.setWorkerUrl(workerUrl);
import type { Valor } from './dados';

export const RAMPA = ['#f4dfe4', '#e3aab8', '#c86c84', '#9c3651', '#5e1528']; // vinho, claro→escuro
export const COR_ZERO = '#efece6';
export const COR_INDISP = '#ffffff';

type GJ = { type: 'FeatureCollection'; features: { properties: { cd: string }; geometry: { coordinates: unknown } }[] };

function hachura(): ImageData {
  const c = document.createElement('canvas'); c.width = 8; c.height = 8;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e3e5e8'; g.fillRect(0, 0, 8, 8);
  g.strokeStyle = '#7d848b'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(0, 8); g.lineTo(8, 0); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(6, 10); g.lineTo(10, 6); g.stroke();
  return g.getImageData(0, 0, 8, 8);
}

function limites(gj: GJ): [[number, number], [number, number]] {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  const visitar = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number') {
      const [x, y] = c as number[];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    } else if (Array.isArray(c)) c.forEach(visitar);
  };
  gj.features.forEach((f) => visitar(f.geometry.coordinates));
  return [[x0, y0], [x1, y1]];
}

export class Mapa {
  map: maplibregl.Map;
  private pronto: Promise<void>;
  private popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: '280px' });
  private conteudo = new Map<string, string>();
  private selecionados = new Set<string>();

  constructor(el: HTMLElement, gj: GJ, rotulo: string, aoClicar: (cd: string) => void) {
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', rotulo);
    this.map = new maplibregl.Map({
      container: el,
      style: { version: 8, sources: {}, layers: [{ id: 'fundo', type: 'background', paint: { 'background-color': '#ffffff' } }] },
      bounds: limites(gj), fitBoundsOptions: { padding: 12 },
      attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    this.map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Malha municipal: IBGE' }));
    this.pronto = new Promise((ok) => this.map.on('load', () => {
      this.map.addImage('hachura', hachura());
      this.map.addSource('mun', { type: 'geojson', data: gj as unknown as GeoJSON.FeatureCollection, promoteId: 'cd' });
      this.map.addLayer({ id: 'preench', type: 'fill', source: 'mun', paint: {
        'fill-color': ['coalesce', ['feature-state', 'cor'], COR_INDISP],
      } });
      this.map.addLayer({ id: 'suprimido', type: 'fill', source: 'mun', paint: {
        'fill-pattern': 'hachura',
        'fill-opacity': ['case', ['==', ['feature-state', 'sit'], 'suprimido'], 1, 0],
      } });
      this.map.addLayer({ id: 'contorno', type: 'line', source: 'mun', paint: { 'line-color': '#9aa3ab', 'line-width': 0.5 } });
      this.map.addLayer({ id: 'selecao', type: 'line', source: 'mun', paint: {
        'line-color': '#1f4e5a',
        'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 2.5, 0],
      } });
      this.map.on('mousemove', 'preench', (ev) => {
        const f = ev.features?.[0]; if (!f) return;
        this.map.getCanvas().style.cursor = 'pointer';
        this.popup.setLngLat(ev.lngLat).setHTML(this.conteudo.get(String(f.id)) || '').addTo(this.map);
      });
      this.map.on('mouseleave', 'preench', () => { this.map.getCanvas().style.cursor = ''; this.popup.remove(); });
      this.map.on('click', 'preench', (ev) => { const f = ev.features?.[0]; if (f) aoClicar(String(f.id)); });
      ok();
    }));
  }

  async pintar(valores: Map<string, Valor>, cortes: number[], tooltip: (cd: string, v: Valor) => string, rotulo: string) {
    await this.pronto;
    this.map.getContainer().setAttribute('aria-label', rotulo);
    for (const [cd, v] of valores) {
      let cor = COR_INDISP;
      if (v.situacao === 'zero') cor = COR_ZERO;
      else if (v.situacao === 'suprimido') cor = '#e3e5e8';
      else if (v.situacao === 'ok' && v.v !== null) cor = RAMPA[classe(v.v, cortes)];
      this.map.setFeatureState({ source: 'mun', id: cd }, { cor, sit: v.situacao });
      this.conteudo.set(cd, tooltip(cd, v));
    }
  }

  async selecionar(cods: string[]) {
    await this.pronto;
    for (const c of this.selecionados) this.map.setFeatureState({ source: 'mun', id: c }, { sel: false });
    this.selecionados = new Set(cods);
    for (const c of cods) this.map.setFeatureState({ source: 'mun', id: c }, { sel: true });
  }

  png(): string { return this.map.getCanvas().toDataURL('image/png'); }
  redimensionar() { this.map.resize(); }
  remover() { this.map.remove(); }
}

export function classe(v: number, cortes: number[]): number {
  let i = 0;
  while (i < cortes.length && v > cortes[i]) i++;
  return Math.min(i, RAMPA.length - 1);
}

/** Cortes por quantis sobre todos os valores (dos dois mapas, quando lado a lado). */
export function cortesQuantis(vals: number[]): number[] {
  const s = vals.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (s.length < 5) return s.length ? [s[Math.floor(s.length / 2)]] : [];
  const q = [0.2, 0.4, 0.6, 0.8].map((p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]);
  return [...new Set(q)];
}
