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

## Resumo diário por e-mail

No painel, quem pode emitir notas liga "Receber por e-mail um resumo diário dos eventos" por empresa
(`PUT /v1/companies/{id}/fiscal-events/digest`, guardado em `purchase_note_sync_states.events_digest`).
Às 8h05 (Brasília) o worker olha as últimas 24 horas de cada empresa em produção com o resumo ligado e
manda um e-mail aos membros da conta só quando há novidade:

- notas de compra canceladas pelo fornecedor (número e fornecedor, até 5 nomes);
- notas de compra com carta de correção;
- notas de compra com o prazo de resposta acabando em até 15 dias;
- eventos das notas emitidas pela empresa recusados pela SEFAZ;
- busca automática das notas de compra parada por recusa ou espera da SEFAZ.

O resumo não consulta a SEFAZ. Cada empresa recebe no máximo um por dia, mesmo que o worker rode de
novo. Empresas em homologação não recebem. Os webhooks não mandam esses eventos por enquanto.

## Saúde da busca

No topo do painel, um quadro mostra, por empresa, sem consultar nada fora:

- notas de compra (NF-e) e CT-e de frete: última leitura, se a SEFAZ pediu pausa ou bloqueou (até
  quando e o motivo), se a busca automática está ligada e quantos documentos faltam ler (diferença
  entre o último NSU lido e o maior que a SEFAZ informou);
- NFS-e do portal nacional: última leitura e falhas seguidas;
- certificado A1: dias até vencer, ou vencido;
- NSUs sem documento guardado dentro da faixa já lida (até os últimos mil): muitas vezes é um
  documento que o RGNotas não lê, como um evento de CT-e.

Cada NSU sem documento pode ser lido de novo pela consulta individual (`consNSU`, NT 2014.002), com
`POST /v1/companies/{id}/purchase-notes/recover-nsu`. Só vale para um NSU que a SEFAZ já entregou à
empresa e entra no mesmo limite de 20 consultas por hora da consulta por chave. Rota do quadro:
`GET /v1/companies/{id}/fiscal-events/health`.
