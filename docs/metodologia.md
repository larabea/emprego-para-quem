## Pergunta e unidade de análise

O painel descreve **quem é contratado** no emprego formal do Piauí. A unidade de análise é a
**admissão**: cada registro de movimentação do Novo Caged com `saldomovimentacao = 1`. Uma pessoa
admitida duas vezes no período conta duas vezes. O Novo Caged acompanha **movimentações formais**
(admissões e desligamentos de vínculos celetistas declarados pelos empregadores); ele não mede o
estoque de pessoas ocupadas, a informalidade, o desemprego nem o serviço público estatutário.

## Indicadores

| Indicador | Definição | Unidade |
|---|---|---|
| Número de admissões | Contagem de admissões elegíveis no recorte | admissões |
| Participação nas admissões | Admissões do grupo ÷ todas as admissões do recorte (o denominador inclui as admissões com informação ignorada) | % das admissões |
| Proporção de informação ignorada | Participação do grupo “não identificado / não informado” da dimensão | % das admissões |
| Mediana real do salário de entrada | Mediana (interpolada, `quantile_cont(0,5)`) dos salários válidos do recorte, corrigidos pelo IPCA | R$ do mês-base, por mês |
| Variação | Diferença entre duas participações | pontos percentuais (p.p.) |

Toda mediana é calculada **diretamente sobre os registros elegíveis** da combinação (território ×
período × recorte × grupo × jornada) durante o pré-processamento. Nenhuma mediana estadual é
derivada de medianas municipais.

## Período de referência

* **Competência** é o mês a que a movimentação se refere (`competenciamov`), não o mês de declaração.
* São processadas as **24 competências mais recentes** publicadas.
* **Visão mensal**: cada competência isolada.
* **Visão acumulada em 12 meses**: soma das 12 competências terminadas no mês indicado. A janela anterior
  (12 meses imediatamente anteriores) é usada nas comparações “cresceu/diminuiu”.

## Revisões: declarações fora do prazo e exclusões

O PDET publica, a cada mês, três arquivos: `CAGEDMOV` (declarações no prazo), `CAGEDFOR` (declarações
fora do prazo, que podem se referir a competências anteriores) e `CAGEDEXC` (exclusões). Para cada
competência processada, o pipeline:

1. reúne os registros `MOV` da competência e todos os registros `FOR` com a mesma `competenciamov`,
   de qualquer pasta de declaração posterior já publicada;
2. remove os registros `EXC` da mesma competência por **diferença de multiconjuntos** (`EXCEPT ALL`)
   sobre as colunas comuns da movimentação (competência, município, seção, subclasse, saldo, CBO,
   escolaridade, idade, horas, raça/cor, sexo, salário, indicadores de intermitente e parcial, tipo de
   movimentação). Exclusões sem par exato são contadas no manifesto (`exclusoes_sem_par`).

A cada nova competência, as 24 competências são **reprocessadas** a partir do cache dos arquivos
oficiais. Assim as revisões publicadas depois entram automaticamente e reexecutar a mesma versão dos
dados produz arquivos idênticos (ordenação determinística, sem duplicação).

## Território

* Chave canônica: **código IBGE de 7 dígitos**. O Novo Caged usa 6 dígitos (sem o dígito verificador);
  a conversão está em `data/ref/conversao_codigos.csv`, gerada da API de Localidades e validada
  (224 municípios, sem colisão entre códigos de 6 dígitos).
* Admissões com município não reconhecido entram no total do Piauí e na linha técnica “município não
  identificado” (`ni:22`), que não aparece no mapa.
* **Territórios de Desenvolvimento**: o filtro fica desabilitado até que a composição municipal seja
  conferida na fonte oficial do Estado (ver `config/territorios/README.md`). Quando habilitado, as
  contagens e medianas do território são calculadas a partir dos registros, não de agregados municipais.

## Grupos comparados

As dimensões são **sexo**, **faixa etária**, **raça/cor** e **escolaridade**, com os códigos do layout do
Novo Caged mapeados em `config/categorias.yaml`. Códigos ausentes viram “não identificado”. Um código
**desconhecido** (fora do mapeamento) **bloqueia a publicação** do lote, para evitar classificação silenciosa.

* Faixa etária: idade em anos completos; idade ausente, menor que 14 ou maior que 99 é “não identificada”.
* Raça/cor: “não informada” (6) e “não identificada” (9) são somadas como informação ignorada.
* Escolaridade: níveis agrupados em sete categorias (ver dicionário de dados).

## Setor e ocupação

* **Setor**: grandes grupamentos (Agropecuária, Indústria, Construção, Comércio, Serviços) a partir da
  seção CNAE 2.0; seção ausente vira “setor não identificado”.
* **Ocupação**: CBO 2002, nos níveis de **grande grupo** (1º dígito) e **subgrupo principal** (2 dígitos).
  Código fora do formato de 6 dígitos vira “ocupação não identificada”.
* Combinações suportadas pela base agregada: setor com todos os períodos; ocupação só nas janelas de 12
  meses; **setor e ocupação não são cruzados** (o painel desabilita a combinação).

## Salário de entrada

* Valor: campo `salario` do registro (salário contratual mensal informado na admissão).
* **Válido** para a mediana quando: valor > 0; trabalhador não intermitente; e valor entre **0,3** e
  **100 salários mínimos** vigentes na competência (`config/salario_minimo.csv`, com o ato legal de cada valor).
  Salários fora dessas regras não entram na mediana, mas a admissão entra nas contagens.
* **Correção monetária**: IPCA, SIDRA tabela **1737**, variável **2266** (número-índice, dez/1993 = 100), Brasil.
  Fórmula: `salário_real = salário_nominal × (IPCA[mês-base] / IPCA[competência])`. O **mês-base** é a
  competência mais recente do Caged (ou o último IPCA publicado, se ainda não houver índice para ela) e
  aparece no painel e no manifesto.
* **Jornada**: a visão “comparável” restringe a contratos de **40 a 44 horas semanais**, não intermitentes e
  não parciais, para reduzir o efeito de jornadas diferentes sobre o salário mensal.

## Sigilo de células pequenas

* **Contagens** de 1 a **9** admissões não são divulgadas (mínimo de **10**). Participações cujo numerador ou
  denominador está suprimido também não são divulgadas.
* **Supressão complementar**: as contagens publicadas formam somas conhecidas (grupos → total; municípios →
  Piauí; setores → total; grandes grupos → total; subgrupos → grande grupo; meses → 12 meses). Sempre que uma
  dessas somas teria exatamente uma célula suprimida, o pipeline suprime também a menor célula positiva
  restante, repetindo até nenhuma soma permitir deduzir um valor por subtração.
* Grupos de **informação ignorada** não revelam atributo de pessoa e ficam fora da supressão primária, mas
  podem ser suprimidos como complemento.
* **Medianas** só são divulgadas com pelo menos **30 salários válidos** e quando a contagem correspondente não
  está suprimida.
* A mesma regra vale para mapas, gráficos, dicas de ferramenta e CSV: o navegador só recebe agregados
  permitidos. Zero, dado suprimido e dado indisponível têm cores e rótulos distintos.

## Como ler as comparações

* **Diferença bruta**: compara grupos com todas as ocupações juntas. Reflete também a distribuição dos
  grupos entre ocupações, setores e territórios.
* **Comparação dentro da mesma ocupação ou setor**: compara grupos no mesmo recorte; reduz, mas não elimina,
  diferenças de composição (experiência, porte e tipo de empregador, jornada, região).
* Nenhuma diferença mostrada aqui é **estimativa causal de discriminação**.
* Em cada comparação o painel mostra o **denominador** e o **tamanho dos grupos**.

## Limitações

* Cobertura: apenas vínculos formais declarados ao Novo Caged; trabalhadores informais, por conta própria e
  estatutários não aparecem.
* Raça/cor e escolaridade são informadas pelo empregador; a proporção ignorada varia entre territórios e
  pode afetar comparações.
* O salário de admissão não inclui benefícios e pode não refletir o salário após experiência.
* Valores recentes podem mudar quando chegarem declarações fora do prazo e exclusões.
* Municípios pequenos têm muitas células suprimidas; prefira a visão de 12 meses.
