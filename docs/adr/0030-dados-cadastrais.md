# ADR 0030 — Dados cadastrais da empresa e das lojas

## Status

Aceita para F2 (MORG-001 e a parte de cadastro das lojas do MORG-003). Sujeita ao aceite comercial.

## Decisão

1. **Um registro para a empresa e um por loja**, todos opcionais: razão social, CNPJ, telefone, e-mail e endereço. A loja não herda
   dados da empresa em silêncio; quem usar esses dados (comprovante, fiscal) decidirá de onde ler.
2. **CNPJ numérico ou alfanumérico**, com os dígitos verificadores conferidos. Não há consulta à Receita Federal: o dado é o que o
   proprietário declarou. O mesmo CNPJ pode aparecer em mais de uma loja ou empresa.
3. **Só o proprietário altera**; gerente e supervisor consultam. O código da loja é fixo.
4. **O nome da empresa** passa a ser editável no painel. O banco libera à API só a coluna do nome, e só da empresa em contexto.
5. **A auditoria guarda quais campos mudaram**, sem copiar endereço, telefone ou e-mail.

## Consequências

- Terminais mostram o nome novo ao reiniciar o aplicativo.
- Os dados ainda não aparecem em comprovante nem documento fiscal, e não habilitam emissão.
- Se duas pessoas salvarem o mesmo registro ao mesmo tempo, vale o último.
- Franquias, desativação de loja e mudança de fuso horário não fazem parte desta entrega.
