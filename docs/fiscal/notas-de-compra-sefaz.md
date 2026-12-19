# Notas de compra direto da SEFAZ (NFeDistribuicaoDFe)

Produtos → Notas de compra lista as NF-e que os fornecedores emitiram para o CNPJ da empresa,
lidas no Ambiente Nacional com o certificado A1 da própria empresa. Fonte: NT 2014.002 (Web Service
NFeDistribuicaoDFe, leiaute `distDFeInt` 1.01) e o Manual de Orientação do Contribuinte para o evento
Ciência da Operação (210210).

## O que acontece em cada clique

| Ação | O que vai para a SEFAZ | O que muda no RGNotas |
| --- | --- | --- |
| Abrir a página | nada | nada |
| **Buscar agora** | `distNSU` a partir do último NSU lido (até 5 lotes por clique) | guarda os resumos (`resNFe`), as notas completas (`procNFe`) e todos os eventos (`resEvento` e `procEventoNFe`) que vierem, com o XML; um cancelamento (evento 110111) também marca a nota como cancelada |
| **Buscar sozinho** (desligado por padrão) | o mesmo `distNSU`, de hora em hora (`17 * * * *`, America/Sao_Paulo), só para quem ligou | o mesmo da busca manual |
| **Baixar ZIP** | nada | junta o XML completo das notas do período (até 366 dias e 1.000 notas) ou das marcadas (até 100) e a planilha `resumo.csv` com todas as notas escolhidas |
| **Baixar XML completo** | evento 210210 (cOrgao 91), uma vez por nota, e depois `consChNFe` | guarda o `procNFe` |
| **Pedir XML completo das marcadas** | depois da confirmação, a fila do worker (a cada 10 minutos) manda o evento 210210 uma vez por nota e o `consChNFe`, no máximo 20 consultas por chave por hora por empresa, somadas às do botão de uma nota | marca a nota como "na fila"; guarda o `procNFe` quando chega; até 5 tentativas, e uma Ciência recusada tira a nota da fila com o motivo |
| **Pedir o XML completo de toda nota nova** (desligado por padrão) | o mesmo da fila, para cada resumo novo que a busca trouxer | põe as notas novas na fila |
| **Responder** | um evento conclusivo (cOrgao 91, `nSeqEvento` 1): Confirmação da Operação (210200), Desconhecimento da Operação (210220) ou Operação não Realizada (210240, com `xJust` de 15 a 255 caracteres) | guarda a resposta, a data, o protocolo e o motivo; só depois de a SEFAZ registrar, e uma vez por nota |
| **Eventos** | nada | mostra os eventos já guardados da nota (cancelamento, carta de correção, comprovante de entrega e outros), com o texto da correção ou o motivo, o protocolo e o XML de cada um |
| **Importar para produtos** | nada | a prévia usa a importação de XML de compra que já existe; só o clique em "Salvar" grava produtos, e "Somar ao estoque" vale uma vez por nota |

A Ciência da Operação só registra que a empresa viu a nota: não confirma nem recusa a compra. A
busca automática nunca registra Ciência, nunca baixa o XML completo e nunca mexe nos produtos.

"Responder" é a manifestação conclusiva do destinatário. A SEFAZ aceita cada evento em prazos
contados da autorização da nota (10 dias para a Ciência e, desde 01/06/2026, 90 dias para as
respostas conclusivas, pelo Ajuste SINIEF 14/2026 e a NT 2020.001 v1.60) e recusa fora deles; a
recusa aparece com o código da SEFAZ e nada é gravado. O RGNotas não troca uma resposta por outra:
se a empresa precisar mudar a resposta, isso fica fora do sistema por enquanto.

## Espera da SEFAZ

A consulta por chave (`consChNFe`) tem um limite próprio de 20 por hora (NT 2014.002, mensagem do
`cStat 656`). O RGNotas guarda a janela (`key_window_started_at` e `key_queries`) por empresa e
ambiente e não passa desse número, nem somando o botão de uma nota e a fila.

`cStat 137` (nenhum documento) e `656` (consumo indevido) pedem uma hora sem nova consulta. O
RGNotas guarda `next_allowed_at` por empresa e ambiente e não consulta antes disso, nem no clique;
o mesmo vale quando a leitura chega ao `maxNSU`. O NSU guardado nunca volta para trás.

## Ambientes

- `test`: homologação (`hom1.nfe.fazenda.gov.br`). Com `NFE_TEST_PROVIDER=fake`, nada sai da máquina:
  a busca responde "nenhum documento" e a Ciência e a resposta à nota voltam registradas.
- `live`: produção (`www1.nfe.fazenda.gov.br` e `www.nfe.fazenda.gov.br` para o evento), com as mesmas
  duas chaves da emissão: `NFE_PRODUCTION_ENABLED` e a conta liberada em Admin → Usuários.

Os endereços seguem a tabela de Web Services do Portal da NF-e e ainda não foram usados em produção
com um certificado real.

## Dados

Migração `AddPurchaseNotes`: tabelas `purchase_notes` (uma linha por chave de acesso, empresa e
ambiente) e `purchase_note_sync_states` (NSU, espera e busca automática por empresa e ambiente),
as duas com RLS por conta. Migração `AddPurchaseNoteEvents`: tabela `purchase_note_events`, uma
linha por chave, tipo e sequência do evento, ligada à nota pela chave (o evento pode chegar antes
da nota), também com RLS. O `procEventoNFe` substitui o resumo do mesmo evento, nunca o contrário. Os logs nunca levam o CNPJ nem a chave de acesso.

## Erros da API

`PURCHASE_NOTES_COMPANY_NOT_SUPPORTED` (empresa sem CNPJ ou UF), `PURCHASE_NOTE_NOT_FOUND`,
`PURCHASE_NOTE_NOT_AUTHORIZED` (nota cancelada ou denegada), `PURCHASE_NOTE_AWARENESS_REJECTED`,
`PURCHASE_NOTE_XML_MISSING`, `PURCHASE_NOTE_STOCK_ALREADY_ADDED` e
`PURCHASE_NOTES_SEFAZ_UNAVAILABLE`, além dos erros de certificado e de produção da NF-e.
