## Fontes oficiais e método de coleta

A configuração lida pelo pipeline está em `config/fontes.yaml`; esta página descreve a mesma coisa para
pessoas. Nenhuma fonte usada exige chave de acesso; por isso o projeto não tem `.env.example` nem segredos.

### 1. Novo Caged — microdados de movimentação (MTE/PDET)

* **Página oficial:** <https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/acoes-e-programas/programas-projetos-acoes-obras-e-atividades/estatisticas-trabalho/microdados-rais-e-caged>
* **Método:** download de arquivos oficiais `.7z` por **FTP anônimo** em `ftp://ftp.mtps.gov.br/pdet/microdados/NOVO CAGED/`.
  Estrutura: `<ano>/<AAAAMM>/CAGEDMOV<AAAAMM>.7z`, `CAGEDFOR<AAAAMM>.7z` e `CAGEDEXC<AAAAMM>.7z`.
* **Formato:** texto delimitado por `;`, codificado em UTF-8, com cabeçalho. O layout e os dicionários
  oficiais ficam na mesma pasta FTP (“Layout Novo Caged Movimentação”).
* **Campos usados:** `competênciamov`, `uf`, `município` (6 dígitos), `seção`, `subclasse`,
  `saldomovimentação`, `cbo2002ocupação`, `graudeinstrução`, `idade`, `horascontratuais`, `raçacor`,
  `sexo`, `salário`, `indtrabintermitente`, `indtrabparcial`, `tipomovimentação`.
  Os nomes são normalizados (sem acentos, minúsculas); se faltar uma coluna obrigatória, o lote falha e
  lista as colunas encontradas.
* **Período:** 24 competências mais recentes (`meses_processados`), a partir de 2020-01.
* **Paginação:** não há; um arquivo por mês e tipo. **Autenticação:** FTP anônimo.
* **Limites e cortesia:** downloads sequenciais, pausa de 1 s entre arquivos, até 4 tentativas com espera
  progressiva (5 s, 10 s, 20 s…, teto de 60 s); arquivos já baixados ficam no cache e só são baixados de novo
  quando o tamanho no servidor muda.
* **Unidade:** registro de movimentação; o projeto usa apenas admissões (`saldomovimentação = 1`).
* **Observação do ambiente de construção:** o FTP não estava acessível no ambiente em que o projeto foi criado;
  a coleta foi exercitada com arquivos sintéticos no mesmo layout. A primeira coleta real acontece no GitHub Actions.

### 2. IBGE — API SIDRA, IPCA

* **Documentação:** <https://apisidra.ibge.gov.br/home/ajuda>
* **Endpoint:** `https://apisidra.ibge.gov.br/values/t/1737/n1/all/v/2266/p/all`
* **Tabela 1737** (IPCA — série histórica), **variável 2266** (número-índice, base dez/1993 = 100), nível
  Brasil (`n1/all`), todos os meses (`p/all`).
* **Resposta:** JSON; a primeira linha é o cabeçalho (o pipeline identifica a dimensão “Mês” pelo nome).
* **Paginação:** não há. **Autenticação:** não exige.
* **Uso:** correção dos salários de admissão para o mês-base (ver Metodologia).

### 3. IBGE — API de Localidades

* **Documentação:** <https://servicodados.ibge.gov.br/api/docs/localidades>
* **Endpoint:** `https://servicodados.ibge.gov.br/api/v1/localidades/estados/22/municipios`
* **Campos:** `id` (código de 7 dígitos), `nome`. **Paginação:** não há. **Autenticação:** não exige.
* **Validação:** 224 municípios, códigos únicos de 7 dígitos com prefixo 22, conversão 6→7 dígitos sem colisão.

### 4. IBGE — API de Malhas (v3)

* **Documentação:** <https://servicodados.ibge.gov.br/api/docs/malhas?versao=3>
* **Endpoint:** `https://servicodados.ibge.gov.br/api/v3/malhas/estados/22`
  com `formato=application/vnd.geo+json`, `intrarregiao=municipio`, `qualidade=intermediaria`.
* **Campo de código:** `codarea`. **Paginação:** não há. **Autenticação:** não exige.
* **Simplificação:** `mapshaper -simplify 12% keep-shapes`, precisão 0,0001 grau, com topologia preservada.
  O arquivo publicado (`public/data/geo/pi-municipios.geojson`) é versionado junto com os dados e traz a fonte e
  os parâmetros de simplificação. Validação: uma feição por município da lista oficial.

### 5. Classificações: CNAE 2.0 e CBO 2002

* **CNAE (seções):** API CNAE do IBGE, `https://servicodados.ibge.gov.br/api/v2/cnae/secoes` (rótulos das 21 seções).
  O agrupamento em grandes grupamentos fica em `config/categorias.yaml`.
* **CBO 2002:** o projeto usa os códigos do próprio Caged. Os rótulos dos 10 grandes grupos estão em
  `config/categorias.yaml`. Para rótulos dos subgrupos principais, baixe a estrutura oficial da CBO no site do
  MTE (<https://cbo.mte.gov.br/>, seção de downloads) e salve `CBO2002 - Subgrupo Principal.csv` em
  `config/cbo/`. Sem esse arquivo, os subgrupos aparecem pelo código.

### 6. Territórios de Desenvolvimento do Piauí

Desabilitado até a composição ser verificada na fonte oficial do Estado (Seplan-PI / legislação estadual).
Ver `config/territorios/README.md` para o formato e as regras de validação.

## Manifesto

Cada lote grava em `public/data/manifest.json`: fonte, URL, método, data da coleta, competências, arquivos (nome,
tamanho, SHA-256, linhas do Piauí), contagens de registros, resultado de cada regra de validação, estatísticas
de sigilo e histórico dos últimos 20 lotes.
