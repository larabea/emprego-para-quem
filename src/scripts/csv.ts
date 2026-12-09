// CSV para Excel em português: separador ';', vírgula decimal e UTF-8 com BOM.
// Células suprimidas ou indisponíveis saem vazias, com a situação em coluna própria.
export function paraCSV(linhas: (string | number | null | undefined)[][]): string {
  const cel = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v).replace('.', ',');
    return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return '﻿' + linhas.map((l) => l.map(cel).join(';')).join('\r\n') + '\r\n';
}

export function baixarURL(url: string, nome: string) {
  const a = document.createElement('a');
  a.href = url; a.download = nome; document.body.append(a); a.click(); a.remove();
}

export function baixarCSV(nome: string, linhas: (string | number | null | undefined)[][]) {
  const blob = new Blob([paraCSV(linhas)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  baixarURL(url, nome);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
