# Territórios de Desenvolvimento (TD) do Piauí

O filtro territorial do site fica **desabilitado** enquanto este diretório não
tiver um arquivo `composicao.csv` verificado na fonte oficial do Estado do Piauí.

Motivo: no ambiente em que o projeto foi construído não foi possível acessar
a fonte oficial (Seplan-PI / legislação estadual) para conferir a composição
municipal vigente. A regionalização foi criada pela Lei Complementar estadual
nº 87/2007 e alterada depois; a composição usada precisa ser conferida no
texto legal vigente ou na publicação oficial da Seplan-PI.

## Como habilitar

1. Obtenha a composição municipal na fonte oficial (texto da lei vigente ou
   tabela oficial da Seplan-PI).
2. Crie `config/territorios/composicao.csv` com o cabeçalho exato:

   ```
   codigo_ibge,territorio_id,territorio_nome
   2211001,entre_rios,Entre Rios
   ```

   (o exemplo acima ilustra apenas o formato; confira o território de cada
   município na fonte).
3. Preencha `config/territorios/referencia.yaml`:

   ```yaml
   fonte: "Lei Complementar nº ..., Anexo ..."
   url: "https://..."
   data_consulta: "AAAA-MM-DD"
   cobertura: "224 municípios"
   ```
4. Rode `python -m pipeline.run --etapas referencias,agregar`. A validação
   exige os 224 municípios, cada um em exatamente um território, códigos de
   sete dígitos existentes na lista do IBGE, e um `referencia.yaml` completo.
   Se qualquer regra falhar, o filtro continua desabilitado e o motivo aparece
   no manifesto e no site.
