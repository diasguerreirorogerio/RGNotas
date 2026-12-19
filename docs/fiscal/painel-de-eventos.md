# Painel de eventos das notas

A página "Eventos das notas" (`/app/events`) junta, numa lista só, os eventos das notas da empresa,
emitidas ou recebidas. Só lê o que o RGNotas já guarda: abrir a página não consulta a SEFAZ nem o
portal nacional.

## De onde vem cada linha

| Origem | Tabela | O que aparece |
| --- | --- | --- |
| Recebida | `purchase_note_events` | os eventos que a distribuição de DF-e trouxe para as notas de compra, com o XML |
| Resposta | `purchase_notes` | a Ciência (210210) e a resposta conclusiva (210200, 210220, 210240) que a empresa registrou, quando a SEFAZ ainda não distribuiu o mesmo evento |
| NF-e e NFC-e emitidas | `nfe_document_events` | cancelamento e carta de correção, registrados, pendentes ou recusados (com `cStat` e motivo) |
| NFS-e emitidas | `nfse_invoice_events` (origem `portal`) | o que o portal nacional informou: cancelamento, confirmação ou rejeição do tomador e outros |

Quem só pode ver NF-e não vê as NFS-e, e o contrário também: a API monta a lista com as origens que
o papel da pessoa permite.

## Contadores

- **Notas de compra sem resposta:** autorizadas, sem resposta conclusiva, emitidas há menos de 90 dias.
- **Prazo acaba em até 15 dias:** dessas, as emitidas há 75 a 90 dias. O prazo de 90 dias vale desde
  01/06/2026 (Ajuste SINIEF 14/2026, NT 2020.001 v1.60) e é contado aqui pela data de emissão, que
  fica muito perto da autorização.
- **Notas de compra canceladas nos últimos 7 dias.**
- **Eventos recusados das próprias notas nos últimos 30 dias.**

## Rotas

`GET /v1/companies/{id}/fiscal-events` (filtros `from`, `to`, `direction`, `model`, `status`,
`types`, `q`, `actionable`, `page`, `pageSize`) e `GET /v1/companies/{id}/fiscal-events/summary`,
fora da API pública.
