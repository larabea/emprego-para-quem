# Emprego para Quem?

**Monitor das desigualdades no acesso ao emprego formal no Piauí.**

Site estático de dados que mostra quem é contratado com carteira assinada no Piauí, em quais ocupações e
com que salário de entrada, a partir das admissões do **Novo Caged** (MTE/PDET). Projeto independente de
**Lara Beatriz de Carvalho Silva**, sem vínculo com órgãos públicos.

* **Painel** com três abas: *Quem foi contratado*, *Ocupações* e *Salário de entrada*.
* Mapa por município (MapLibre GL JS com a malha oficial do IBGE, sem mapa de fundo nem token),
  gráficos (Apache ECharts), tabela equivalente ao mapa, comparação de até 3 municípios, filtros na URL,
  CSV do recorte, PNG dos gráficos e ficha para impressão.
* Pipeline em **Python + DuckDB**: coleta, validação, agregação, regra de sigilo e manifesto.
* Atualização automática por **GitHub Actions** e publicação no **GitHub Pages**.

## Situação dos dados nesta entrega

O ambiente em que o projeto foi construído **não tinha acesso** às fontes oficiais (IBGE, SIDRA e FTP do
MTE estavam bloqueados). Por isso:

* `public/data/` traz apenas o **esqueleto**: manifesto com todos os módulos marcados como
  *indisponível* e os metadados das categorias. O site abre e mostra esse estado explicitamente,
  sem nenhum número inventado.
* Toda a lógica foi testada com um conjunto **100% sintético** (`tests/fixtures/gerar_fixture.py`), no
  mesmo layout dos arquivos oficiais. Esses dados só existem durante os testes e o site mostra uma faixa
  “DADOS SINTÉTICOS DE TESTE” quando são usados.
* A **primeira coleta real** acontece na primeira execução do workflow *Atualizar dados e publicar*
  no GitHub (passo a passo abaixo).

## Requisitos (Windows)

* [Node.js 22 LTS](https://nodejs.org/) (inclui o npm)
* [Python 3.12](https://www.python.org/downloads/) (marque “Add python.exe to PATH”)
* [Git](https://git-scm.com/download/win) e [VS Code](https://code.visualstudio.com/)

Nenhuma fonte exige chave de acesso, então não há `.env` nem segredos a configurar.

## Rodar localmente no Windows

1. Descompacte o ZIP e abra a pasta `emprego-para-quem` no VS Code (*File → Open Folder*).
2. Abra o terminal do VS Code (*Terminal → New Terminal*, PowerShell) e rode:

   ```powershell
   npm ci
   py -3.12 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install --require-hashes -r requirements.lock
   npm run dev
   ```

   Se o PowerShell bloquear o `Activate.ps1`, rode antes:
   `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
3. Abra <http://localhost:4321/emprego-para-quem/>. O site local usa o mesmo subcaminho do GitHub Pages.

Para ver o build final: `npm run build` e depois `npm run preview`.

## Atualizar os dados manualmente

Com o ambiente Python ativado e acesso à internet (o FTP do MTE usa a porta 21 e o modo passivo):

```powershell
python -m pipeline.run                     # todas as etapas
python -m pipeline.run --forcar            # reprocessa mesmo sem competência nova
python -m pipeline.run --etapas ipca       # só uma etapa
python -m pipeline.run --verificar-build   # só confirma se o build passar
```

O lote baixa os arquivos para `data/cache/` (ignorado pelo Git), valida e só então troca `public/data/`.
Se algo falhar, a versão anterior é preservada. Códigos de saída: `0` concluído, `1` nada publicado,
`3` publicado parcialmente (o módulo que falhou mantém a versão anterior). O primeiro download do Caged
tem cerca de 24 arquivos mensais grandes; os seguintes só baixam o que é novo.

## Testes

```powershell
python -m pytest -q          # pipeline com dados sintéticos: sigilo, mediana, idempotência, falhas
npx playwright install chromium
npm run test:e2e             # site no caminho /emprego-para-quem/ (mapa, filtros, CSV, impressão...)
```

## Publicar no GitHub Pages

1. Crie um repositório **público** chamado `emprego-para-quem` no GitHub (sem README inicial).
2. No terminal, dentro da pasta do projeto:

   ```powershell
   git init -b main
   git add .
   git commit -m "Primeira versão"
   git remote add origin https://github.com/SEU_USUARIO/emprego-para-quem.git
   git push -u origin main
   ```
3. No repositório: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. **Settings → Actions → General → Workflow permissions → Read and write permissions** (o workflow grava
   os dados validados no ramo `dados`).
5. Aba **Actions → Atualizar dados e publicar → Run workflow** (ou espere o push disparar).
   O primeiro lote coleta IBGE, IPCA e Caged; pode levar alguns minutos.
6. O endereço aparece no resumo da execução (job *publicar*) e em **Settings → Pages**:
   `https://SEU_USUARIO.github.io/emprego-para-quem/`.

O workflow roda todo dia às 08:37 (horário de Fortaleza). Sem competência nova, ele só registra a
verificação. Para reprocessar, use *Run workflow* com “Reprocessar mesmo sem competência nova”.

### Onde ficam os dados publicados

O ramo `dados` guarda **só a última versão válida** de `public/data` (um único commit sobrescrito a cada
lote). O ramo `main` guarda o código e o esqueleto. Assim o histórico não cresce com os arquivos mensais, e o
site é sempre publicado com a última versão válida, mesmo quando uma fonte oficial está fora do ar.

## Estrutura

```
config/            fontes.yaml, categorias.yaml, salario_minimo.csv, territorios/, cbo/
pipeline/          coleta (rede, referencias, ipca, caged), agregar, validar, publicar, run
public/data/       dados publicados (esqueleto no main; versão real no ramo "dados")
src/               site Astro: páginas, painel, mapa, gráficos, estilos
docs/              metodologia.md, fontes.md, dicionario-de-dados.md (também exibidos no site)
tests/             pytest e gerador de dados sintéticos
e2e/               testes Playwright
scripts/           preparação dos testes e servidor estático local
.github/workflows/ atualizar-e-publicar.yml, testes.yml
```

## Habilitar recursos que dependem de verificação manual

* **Territórios de Desenvolvimento**: siga `config/territorios/README.md`. Depois de validada, a
  composição habilita o filtro territorial automaticamente.
* **Rótulos dos subgrupos da CBO**: salve o arquivo oficial `CBO2002 - Subgrupo Principal.csv` em
  `config/cbo/` (ver `docs/fontes.md`).

## Metodologia, fontes e licenças

* Metodologia: [`docs/metodologia.md`](docs/metodologia.md) (página *Metodologia* do site)
* Fontes e método de coleta: [`docs/fontes.md`](docs/fontes.md)
* Dicionário de dados: [`docs/dicionario-de-dados.md`](docs/dicionario-de-dados.md)
* Licenças e atribuições: [`LICENSE`](LICENSE) e [`ATRIBUICOES.md`](ATRIBUICOES.md)

As diferenças mostradas são descritivas e não estimam discriminação. O Novo Caged acompanha movimentações
do emprego formal, não o total de pessoas ocupadas.
