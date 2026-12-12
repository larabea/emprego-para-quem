<div align="center">

# Emprego para Quem?

**Monitor das desigualdades no acesso ao emprego formal no Piauí: quem é contratado, em quais ocupações e com que salário de entrada**

[![Atualizar dados e publicar](https://github.com/larabea/emprego-para-quem/actions/workflows/atualizar-e-publicar.yml/badge.svg)](https://github.com/larabea/emprego-para-quem/actions/workflows/atualizar-e-publicar.yml)
[![Testes](https://github.com/larabea/emprego-para-quem/actions/workflows/testes.yml/badge.svg)](https://github.com/larabea/emprego-para-quem/actions/workflows/testes.yml)
[![Dados](https://img.shields.io/badge/dados-Novo%20Caged%20%C2%B7%20IBGE-1f4e5a?style=flat-square)](https://larabea.github.io/emprego-para-quem/dados/)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-6b6b6b?style=flat-square)](LICENSE)

### [Acessar o painel →](https://larabea.github.io/emprego-para-quem/)

</div>

## Sobre

O **Emprego para Quem?** acompanha quem está sendo contratado com carteira assinada no Piauí. O painel compara **mulheres e homens, faixas etárias, grupos de raça/cor e níveis de escolaridade** nas admissões dos **224 municípios** do estado, mostrando em quais ocupações cada grupo entra e com que salário.

Os números vêm dos microdados oficiais do **Novo Caged** (Ministério do Trabalho e Emprego) e de dados do **IBGE**, atualizados automaticamente sempre que o Ministério publica uma nova competência.

É uma leitura clara, transparente e reprodutível das diferenças no acesso ao emprego formal, pensada para pesquisa, jornalismo de dados, gestão pública e sociedade civil.

Projeto independente de **Lara Beatriz de Carvalho Silva**. Não é publicação oficial e não representa órgão público ou organismo internacional.

## Perguntas que o painel ajuda a responder

- Qual a participação de mulheres, jovens ou pessoas pretas e pardas nas admissões de cada município?
- Em quais ocupações essa participação cresceu ou diminuiu nos últimos 12 meses?
- Como se compara o salário mediano de entrada entre grupos **dentro da mesma ocupação**?
- Quanto da informação sobre raça/cor ou escolaridade chega sem preenchimento?

## O que o painel oferece

**Páginas:** Painel · Metodologia · Dados e fontes.

| Recurso | Descrição |
|---|---|
| **Três visões** | *Quem foi contratado*, *Ocupações* e *Salário de entrada* |
| **Grupos comparados** | sexo; faixa etária (até 17 anos a 65 ou mais); raça/cor (branca, preta, parda, amarela, indígena); escolaridade (do fundamental incompleto ao superior completo). Registros sem informação aparecem como "ignorado", e nunca são descartados |
| **Mapa municipal** | participação do grupo em destaque nas admissões, com a malha oficial do IBGE e tabela equivalente para todos os municípios |
| **Comparações** | até três municípios lado a lado, com o denominador e o tamanho de cada grupo; comparação por grupo, setor (seção CNAE) ou ocupação (CBO) |
| **Visão de 12 meses** | acumulado móvel e comparação com os 12 meses anteriores, com mapas na mesma escala |
| **O que mudou** | até três destaques calculados automaticamente a cada nova publicação |
| **Jornada comparável** | opção de restringir o salário a jornadas de 40 a 44 horas semanais |
| **Filtros compartilháveis** | período, município, jornada e comparação ficam no link; botão *Copiar link* |
| **Downloads** | CSV do recorte selecionado e gráficos em PNG; arquivos agregados abertos na página Dados e fontes |
| **Ficha para impressão** | versão limpa do recorte, pronta para imprimir ou salvar em PDF |
| **Acessibilidade** | navegação por teclado, foco visível, contraste adequado e tabela equivalente ao mapa |

## Fontes de dados

| Fonte | Instituição | Uso no projeto | Situação |
|---|---|---|---|
| Microdados do Novo Caged | MTE / PDET | admissões, perfil das pessoas contratadas e salários | em produção |
| IPCA (SIDRA, tabela 1737) | IBGE | correção dos salários para valores reais | em produção |
| API de Localidades | IBGE | lista oficial e códigos dos municípios | em produção |
| API de Malhas | IBGE | geometria municipal do mapa | em produção |
| CNAE 2.0 (seções) | IBGE | classificação dos setores | em produção |
| CBO 2002 | MTE | classificação das ocupações | em produção por código; nomes dos subgrupos pendentes (ver *Próximas etapas*) |
| Territórios de Desenvolvimento | Governo do Estado do Piauí | recorte regional | **desativado** até a verificação na fonte oficial |

O painel cobre as **24 competências mais recentes** publicadas. A data de referência, a última coleta, o número de linhas e o resultado das validações de cada fonte aparecem na página [Dados e fontes](https://larabea.github.io/emprego-para-quem/dados/). Endpoints e parâmetros estão em [docs/fontes.md](docs/fontes.md).

## Metodologia em resumo

- **Unidade de análise:** admissões formais registradas no Novo Caged, com os ajustes oficiais de declarações fora do prazo e exclusões.
- **Participação nas admissões:** admissões do grupo divididas pelo total de admissões do recorte.
- **Salário de entrada:** mediana real, corrigida pelo IPCA e calculada diretamente sobre os registros de cada recorte. Há também uma visão restrita a jornadas de 40 a 44 horas semanais.
- **Proteção de dados:**
  - contagens de 1 a 9 admissões não são divulgadas (exceto a categoria "ignorado");
  - não se publica nenhuma soma da qual se possa deduzir um único valor suprimido (supressão complementar);
  - medianas só são divulgadas com pelo menos 30 salários válidos.
- **Leitura responsável:** as diferenças são descritivas. Comparar grupos dentro da mesma ocupação reduz, mas não elimina, diferenças de composição, e não constitui estimativa causal de discriminação.

Metodologia completa em [docs/metodologia.md](docs/metodologia.md); dicionário de dados em [docs/dicionario-de-dados.md](docs/dicionario-de-dados.md).

## Qualidade dos dados

Cada lote publicado passa por **14 regras de validação**, entre elas:

- códigos de sexo, raça/cor e escolaridade reconhecidos;
- nenhuma chave duplicada em contagens ou medianas;
- municípios idênticos à lista oficial do IBGE;
- totais conciliados por grupo, de município para estado, por setor, por grande grupo da CBO e na janela de 12 meses;
- apenas contagens positivas e medianas positivas em reais.

Cada publicação registra em um manifesto a fonte, a competência, a data de coleta, a contagem de linhas e o resultado de cada validação.

## Atualização automática

Os dados são atualizados por **GitHub Actions**, sem servidor próprio, banco de dados, login ou serviços pagos:

1. **Todo dia**, o fluxo verifica se o MTE publicou uma nova competência do Novo Caged.
2. Quando há dados novos, coleta as fontes oficiais, valida esquema, municípios, cobertura, totais e regras de sigilo, e gera os agregados.
3. O site só é publicado depois que os dados **e** o build passam nas validações.
4. Se uma fonte oficial estiver fora do ar, o painel continua no ar com a **última versão válida**.

## Tecnologia

| Camada | Ferramentas |
|---|---|
| Site estático | [Astro](https://astro.build/) + TypeScript |
| Mapa | [MapLibre GL JS](https://maplibre.org/) com polígonos locais do IBGE, sem token nem provedor comercial |
| Gráficos | [Apache ECharts](https://echarts.apache.org/) |
| Dados | Python + [DuckDB](https://duckdb.org/) |
| Automação e hospedagem | GitHub Actions + GitHub Pages |
| Qualidade | testes automatizados do pipeline (pytest) e do site (Playwright) |

## Como rodar localmente

Requisitos: [Node.js 22 LTS](https://nodejs.org/), [Python 3.12](https://www.python.org/downloads/) (no Windows, marque *Add python.exe to PATH*) e [Git](https://git-scm.com/).

```bash
git clone https://github.com/larabea/emprego-para-quem.git
cd emprego-para-quem
npm ci
python -m venv .venv
# Windows: .\.venv\Scripts\Activate.ps1   |   macOS/Linux: source .venv/bin/activate
python -m pip install --require-hashes -r requirements.lock
npm run dev
```

Abra `http://localhost:4321/emprego-para-quem/`.

Outros comandos:

| Comando | Função |
|---|---|
| `python -m pipeline.run` | atualiza os dados a partir das fontes oficiais |
| `python -m pytest -q` | testes do pipeline |
| `npm run test:e2e` | testes do site (na primeira vez: `npx playwright install chromium`) |
| `npm run build` | gera o site estático em `dist/` |

No Windows, se o PowerShell bloquear a ativação do ambiente, rode uma vez `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

<details>
<summary>Estrutura do repositório</summary>

```
config/              configuração das fontes, categorias, salário mínimo e territórios
pipeline/            coleta, validação, agregação, sigilo e publicação dos dados
public/data/         dados publicáveis (a versão vigente fica no ramo "dados")
src/                 site: páginas, painel, mapa, gráficos e estilos
docs/                metodologia, fontes e dicionário de dados
tests/ e e2e/        testes automatizados
.github/workflows/   atualização diária, publicação e testes
```

</details>

## Próximas etapas

- **Territórios de Desenvolvimento:** o filtro será habilitado assim que a composição municipal for conferida na fonte oficial do Estado do Piauí ([como habilitar](config/territorios/README.md)).
- **Nomes dos subgrupos da CBO:** hoje os subgrupos principais aparecem pelo código; os nomes entram quando o arquivo da estrutura oficial do MTE for incluído ([como habilitar](config/cbo/README.md)).

## Limitações

- O Novo Caged registra **movimentações do emprego celetista**. Não mede desemprego, informalidade, trabalho por conta própria nem o total de pessoas ocupadas.
- Raça/cor e escolaridade são **informadas pelo empregador** e podem ter preenchimento incompleto; o painel mostra quanto chega sem informação.
- O município é o do **estabelecimento empregador**, não o de residência do trabalhador.
- Valores recentes podem ser **revisados** quando chegam declarações fora do prazo.

## Como citar

SILVA, Lara Beatriz de Carvalho. **Emprego para Quem?**: monitor das desigualdades no acesso ao emprego formal no Piauí. [*S. l.*]: [*s. n.*], 2026. Painel de dados. Disponível em: https://larabea.github.io/emprego-para-quem/. Acesso em: 12 dez. 2026. Dados: Novo Caged (MTE/PDET) e IBGE.

## Licença

Código sob licença [MIT](LICENSE). Os dados derivados citam as fontes oficiais originais. Bibliotecas (Astro, MapLibre GL JS, Apache ECharts, DuckDB) e fontes tipográficas (Source Sans 3 e Source Serif 4) seguem suas próprias licenças; ver [ATRIBUICOES.md](ATRIBUICOES.md).
