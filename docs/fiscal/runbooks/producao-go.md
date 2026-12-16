# Produção da NF-e e NFC-e em GO (runbook)

Como levar uma empresa de Goiás da homologação para a produção, sem pular etapa. **Nada aqui emite em
produção sozinho**: a produção só abre quando as duas chaves estão ligadas.

## As duas chaves

1. **Plataforma:** `NFE_PRODUCTION_ENABLED=true` no `.env` da API e do worker. Desligada, toda nota em `live`
   responde `422 NFE_PRODUCTION_DISABLED`, para todas as contas.
2. **Conta:** Admin → Usuários → conta → **Produção da NF-e e NFC-e** → "Liberar produção", com motivo (fica
   na auditoria como "Liberou a produção da NF-e"). Sem ela, a nota em `live` da conta responde
   `422 NFE_PRODUCTION_DISABLED` com `details.scope = "account"`. "Retirar liberação" vale para a próxima nota.

Homologação nunca olha nenhuma das duas.

## Lista de verificação (no painel)

A página da empresa mostra o card **Produção da NF-e e NFC-e** (`GET /v1/companies/{id}/nfe-production-readiness`,
só leitura, não chama a SEFAZ). Os testes contam as notas do mesmo CNPJ emitidas em homologação.

| Item | Como fica pronto |
| --- | --- |
| Produção ligada na plataforma | `NFE_PRODUCTION_ENABLED=true` (por último). |
| Conta liberada | Admin → Usuários → "Liberar produção". |
| Empresa em produção | Cadastrar a empresa com o painel no ambiente de produção. |
| Dados completos | Endereço, IE e regime na empresa de produção. |
| Certificado A1 ativo | Enviar o A1 na empresa de produção. |
| IE habilitada | Configurações de NF-e da empresa de produção → conferir na SEFAZ. |
| NF-e autorizada, cancelada, carta de correção | Emitir, cancelar e corrigir uma NF-e em homologação. |
| NFC-e autorizada e cancelada | Venda rápida em homologação e cancelar dentro de 30 minutos. |
| Inutilização (recomendado) | Inutilizar uma faixa em homologação. Não segura a liberação. |
| QR Code da NFC-e em produção | **GO: confirmar com a SEFAZ-GO** (abaixo). |

## O QR Code da NFC-e em GO

A RGNotas gera só o QR Code **v3, sem CSC**. A fonte secundária (sped-nfe) marca a produção de GO como v2,
com CSC. Até alguém confirmar com a SEFAZ-GO que a produção aceita o v3, o item fica "confirmar com a SEFAZ"
e a NFC-e não aparece como pronta. A NF-e (modelo 55) não depende disso.

## Ordem sugerida

1. Rodar os testes em homologação ([`nfe-homologacao.md`](./nfe-homologacao.md) e
   [`nfce-homologacao.md`](./nfce-homologacao.md)) até a lista mostrar os testes feitos.
2. Cadastrar a empresa em produção, enviar o A1 e conferir a IE.
3. Liberar a conta no Admin.
4. Só então ligar `NFE_PRODUCTION_ENABLED` (e reiniciar API e worker). Comece pela NF-e.
