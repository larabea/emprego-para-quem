# Emprego para Quem?

**Monitor das desigualdades no acesso ao emprego formal no Piauí.**

[![Atualizar dados e publicar](https://github.com/larabea/emprego-para-quem/actions/workflows/atualizar-e-publicar.yml/badge.svg)](https://github.com/larabea/emprego-para-quem/actions/workflows/atualizar-e-publicar.yml)
[![Testes](https://github.com/larabea/emprego-para-quem/actions/workflows/testes.yml/badge.svg)](https://github.com/larabea/emprego-para-quem/actions/workflows/testes.yml)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-1f4e5a.svg)](LICENSE)

🔗 **Acesse o painel: [larabea.github.io/emprego-para-quem](https://larabea.github.io/emprego-para-quem/)**

---

## Sobre o projeto

*Emprego para Quem?* acompanha **quem está sendo contratado com carteira assinada no Piauí**, em quais
ocupações e com que salário de entrada. O painel compara grupos por **sexo, faixa etária, raça/cor e
escolaridade** nos 224 municípios do estado, a partir das admissões registradas no **Novo Caged**
(Ministério do Trabalho e Emprego) e de dados do **IBGE**.

O objetivo é oferecer uma leitura clara, transparente e reprodutível das diferenças no acesso ao emprego
formal, útil para pesquisa, jornalismo de dados, gestão pública e sociedade civil.

Projeto independente de **Lara Beatriz de Carvalho Silva**, sem vínculo com órgãos públicos ou
organismos internacionais.

## Perguntas que o painel ajuda a responder

- Qual a participação de mulheres, jovens ou pessoas pretas e pardas nas admissões de cada município?
- Em quais ocupações essa participação cresceu ou diminuiu nos últimos 12 meses?
- Como se compara a mediana do salário de entrada entre grupos **dentro da mesma ocupação**?
- Quanto da informação sobre raça/cor ou escolaridade chega sem preenchimento?

## O que você encontra no painel

| Recurso | Descrição |
|---|---|
| **Três visões** | *Quem foi contratado*, *Ocupações* e *Salário de entrada* |
| **Mapa municipal** | Participação do grupo selecionado nas admissões, com a malha oficial do IBGE |
| **Comparações** | Até três municípios lado a lado, com denominador e tamanho de cada grupo |
| **Visão de 12 meses** | Acumulado móvel e comparação com os 12 meses anteriores, com mapas na mesma escala |
| **O que mudou** | Até três destaques calculados automaticamente a cada nova publicação |
| **Filtros compartilháveis** | Período, município, setor, ocupação e jornada salvos no link |
| **Downloads** | CSV do recorte selecionado e gráficos em PNG |
| **Ficha para impressão** | Versão limpa do recorte, pronta para imprimir ou salvar em PDF |
| **Acessibilidade** | Navegação por teclado, foco visível, contraste e tabela equivalente ao mapa |

## Fontes de dados

| Fonte | Instituição | Uso no projeto |
|---|---|---|
| Microdados do Novo Caged | MTE / PDET | Admissões, perfil das pessoas contratadas e salários |
| IPCA — SIDRA, tabela 1737 | IBGE | Correção dos salários para valores reais |
| API de Localidades | IBGE | Lista oficial e códigos dos municípios |
| API de Malhas | IBGE | Geometria municipal do mapa |
| CNAE 2.0 e CBO 2002 | IBGE / MTE | Classificação de setores e ocupações |

Endpoints, parâmetros e método de coleta de cada fonte estão em [`docs/fontes.md`](docs/fontes.md).
A data de referência, a última coleta e a situação de cada fonte aparecem na página
[Dados e fontes](https://larabea.github.io/emprego-para-quem/dados/) do site.

## Metodologia em resumo

- **Unidade de análise:** admissões formais registradas no Novo Caged, com os ajustes oficiais de
  declarações fora do prazo e exclusões.
- **Participação nas admissões:** admissões do grupo ÷ total de admissões do recorte.
- **Salário de entrada:** mediana real, corrigida pelo IPCA, calculada diretamente sobre os registros de
  cada recorte. Há também uma visão com jornada comparável (40 a 44 horas semanais).
- **Proteção de dados:** contagens com menos de 10 admissões e medianas com menos de 30 salários válidos
  não são divulgadas, com supressão complementar para impedir a dedução por subtração.
- **Leitura responsável:** as diferenças são descritivas. Comparações dentro da mesma ocupação reduzem,
  mas não eliminam, diferenças de composição, e não constituem estimativa causal de discriminação.

Metodologia completa: [`docs/metodologia.md`](docs/metodologia.md) ·
Dicionário de dados: [`docs/dicionario-de-dados.md`](docs/dicionario-de-dados.md)

## Atualização automática

Os dados são atualizados por **GitHub Actions**, sem servidor próprio nem banco de dados pago:

1. **Todo dia**, o fluxo verifica se o MTE publicou uma nova competência do Novo Caged.
2. Quando há dados novos, coleta as fontes oficiais, valida esquema, municípios, cobertura,
   totais e regras de sigilo, e gera os agregados.
3. O site só é publicado depois que os dados **e** o build passam nas validações.
4. Se uma fonte oficial estiver fora do ar, o painel continua no ar com a **última versão válida**.

Cada publicação registra em um manifesto a fonte, a competência, a data de coleta, a contagem de linhas
e o resultado de cada validação.

## Tecnologia

| Camada | Ferramentas |
|---|---|
| Site estático | [Astro](https://astro.build/) + TypeScript |
| Mapa | [MapLibre GL JS](https://maplibre.org/) com polígonos locais do IBGE, sem token ou provedor comercial |
| Gráficos | [Apache ECharts](https://echarts.apache.org/) |
| Dados | Python + [DuckDB](https://duckdb.org/) |
| Automação e hospedagem | GitHub Actions + GitHub Pages |
| Qualidade | Testes automatizados do pipeline (pytest) e do site (Playwright) |

## Como rodar localmente

**Requisitos:** [Node.js 22 LTS](https://nodejs.org/), [Python 3.12](https://www.python.org/downloads/) e [Git](https://git-scm.com/).

```bash
git clone https://github.com/larabea/emprego-para-quem.git
cd emprego-para-quem
npm ci
python -m venv .venv
# Windows: .\.venv\Scripts\Activate.ps1   |   macOS/Linux: source .venv/bin/activate
python -m pip install --require-hashes -r requirements.lock
npm run dev
```

Abra <http://localhost:4321/emprego-para-quem/>.

Outros comandos úteis:

```bash
python -m pipeline.run            # atualiza os dados a partir das fontes oficiais
python -m pytest -q               # testes do pipeline
npm run test:e2e                  # testes do site (requer: npx playwright install chromium)
npm run build                     # gera o site estático em dist/
```

> No Windows, se o PowerShell bloquear a ativação do ambiente, rode antes
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## Estrutura do repositório

```
config/              configuração das fontes, categorias, salário mínimo e territórios
pipeline/            coleta, validação, agregação, sigilo e publicação dos dados
public/data/         dados publicáveis (a versão vigente fica no ramo "dados")
src/                 site: páginas, painel, mapa, gráficos e estilos
docs/                metodologia, fontes e dicionário de dados
tests/ e e2e/        testes automatizados
.github/workflows/   atualização diária, publicação e testes
```

## Próximas etapas

- **Territórios de Desenvolvimento:** o filtro será habilitado assim que a composição municipal for
  conferida na fonte oficial do Estado do Piauí ([como habilitar](config/territorios/README.md)).
- **Rótulos detalhados da CBO:** inclusão dos nomes dos subgrupos principais a partir da estrutura
  oficial do MTE ([como habilitar](config/cbo/README.md)).

## Limitações

O Novo Caged registra **movimentações do emprego formal celetista**. Ele não mede desemprego,
informalidade, trabalho por conta própria nem o total de pessoas ocupadas. Raça/cor e escolaridade são
informadas pelo empregador e podem ter preenchimento incompleto. Valores recentes podem ser revisados
quando chegam declarações fora do prazo.

## Como citar

> SILVA, Lara Beatriz de Carvalho. *Emprego para Quem? Monitor das desigualdades no acesso ao emprego
> formal no Piauí.* 2026. Disponível em: <https://larabea.github.io/emprego-para-quem/>.
> Dados: Novo Caged (MTE/PDET) e IBGE.

## Licença

Código sob licença [MIT](LICENSE). Os dados derivados citam as fontes oficiais originais. Bibliotecas e
fontes tipográficas estão em [`ATRIBUICOES.md`](ATRIBUICOES.md).
