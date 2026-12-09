## Dicionário de dados publicados

Todos os arquivos ficam em `public/data/` (no site: `<endereço>/data/`). Tabelas usam o formato
`{"colunas": [...], "linhas": [[...], ...]}`. Nomes de arquivo trocam `:` por `-`.

### Chaves

| Campo | Valores | Significado |
|---|---|---|
| `geo` | `22` · código IBGE de 7 dígitos · `td:<id>` · `ni:22` | Piauí, município, Território de Desenvolvimento, município não identificado |
| `periodo` | `mAAAAMM` · `aAAAAMM` | competência mensal · acumulado de 12 meses terminado em AAAAMM |
| `rec` | `tot` · `setor:<id>` · `gg:<d>` · `sp:<dd>` | todos · grande grupamento de atividade · grande grupo CBO · subgrupo principal CBO (`ign` = não identificado) |
| `dim` | `sexo` · `faixa_etaria` · `raca_cor` · `escolaridade` · `_all` | dimensão; `_all` com `grp = _total` é o total do recorte |
| `grp` | ver tabela de grupos | grupo dentro da dimensão |
| `jornada` | `todas` · `integral` | todas as jornadas · 40 a 44 h, não intermitente, não parcial |

### Valores

| Campo | Tipo | Unidade | Regra de leitura |
|---|---|---|---|
| `n` | inteiro ou `null` | admissões | `null` = **suprimido**; linha ausente = **zero** |
| `ns` | inteiro | salários válidos | só publicado quando ≥ 30 |
| `med` | decimal | R$ do mês-base (IPCA), por mês | linha ausente com admissões = **suprimido** |

“Dado indisponível” significa que o arquivo ou o módulo não foi publicado (ver `manifest.json`).

### Grupos

| Dimensão | `grp` | Rótulo | Códigos do Caged |
|---|---|---|---|
| sexo | `mulher` / `homem` / `ignorado` | Mulheres / Homens / Não identificado | 3 / 1 / 9 |
| faixa_etaria | `ate17`, `a18_24`, `a25_29`, `a30_39`, `a40_49`, `a50_64`, `a65mais`, `ignorado` | faixas em anos | idade |
| raca_cor | `branca`, `preta`, `parda`, `amarela`, `indigena`, `ignorado` | | 1, 2, 3, 4, 5, (6, 9) |
| escolaridade | `fund_inc`, `fund_comp`, `med_inc`, `med_comp`, `sup_inc`, `sup_comp`, `ignorado` | | (1–4), 5, 6, 7, 8, (9, 10, 11, 80), 99 |

### Arquivos

| Arquivo | Conteúdo | Colunas |
|---|---|---|
| `manifest.json` | situação de cada fonte, coleta, validação, sigilo e histórico de lotes | — |
| `destaques.json` | até três destaques de “O que mudou” | indicador, território, período, comparação, valores, n, denominadores |
| `meta/municipios.json`, `meta/municipios.csv` | lista oficial de municípios | `codigo_ibge`, `nome` |
| `meta/conversao_codigos.csv` | conversão de códigos das fontes | `fonte`, `campo_fonte`, `codigo_fonte`, `codigo_ibge` |
| `meta/dimensoes.json` | grupos, cores, setores, rótulos CBO, parâmetros de sigilo | — |
| `meta/periodos.json` | períodos publicados, janelas, mês-base do IPCA | — |
| `meta/ipca.json` | série do IPCA usada (número-índice) | `serie` {AAAAMM: índice} |
| `geo/pi-municipios.geojson` | malha municipal simplificada | `properties.cd` = código IBGE |
| `quem/<periodo>.json` | contagens por território, recorte (total e setores), dimensão e grupo | `geo, rec, dim, grp, n` |
| `ocupacoes/<janela>/rec/<rec>.json` | contagens de uma ocupação em todos os territórios | `geo, dim, grp, n` |
| `ocupacoes/<janela>/geo/<geo>.json` | contagens de todas as ocupações de um território | `rec, dim, grp, n` |
| `salario/<periodo>.json` | medianas reais divulgáveis | `geo, rec, jornada, dim, grp, ns, med` |
| `serie/<geo>.json` | contagens mensais de um território (total e setores) | `periodo, rec, dim, grp, n` |

### CSV baixados no painel

Separador `;`, vírgula decimal, UTF-8 com BOM (abre direto no Excel em português). Valores suprimidos ou
indisponíveis ficam vazios e a coluna `situacao` explica o motivo. Cada CSV traz período, recorte, unidade e
denominador.
