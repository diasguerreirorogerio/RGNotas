# NFS-e recebidas

A página "NFS-e recebidas" (`/app/invoices/received`, botão na tela de NFS-e) lista as NFS-e que
outros prestadores emitiram para a empresa, como tomadora ou intermediária.

## De onde vêm

A leitura do portal nacional (`portal-sync`) já pede ao Ambiente de Dados Nacional, com o certificado
A1 da empresa, todos os documentos do CNPJ por NSU (`GET /DFe/{NSU}`) e guarda cada um em
`portal_documents`. O ADN entrega as notas em que a empresa é emitente, tomadora ou intermediária,
e os eventos dessas notas. Até aqui, as notas recebidas ficavam guardadas sem aparecer em lugar
nenhum.

Uma nota é recebida quando o CNPJ do prestador, que está na chave de acesso (14 posições a partir da
10ª), não é o CNPJ da empresa. A página só lê o que já está guardado: abrir a lista não consulta o
portal, e não há migração.

## O que aparece

- prestador (nome lido do XML e CNPJ da chave), número, data de emissão, serviço e valor líquido;
- situação: cancelada quando o portal distribuiu um evento de cancelamento para a chave;
- os eventos da nota (cancelamento, confirmação ou rejeição do tomador e outros), cada um com o XML;
- o XML da nota.

Os eventos das NFS-e recebidas também entram no painel de eventos, como "recebida · NFS-e".

## Rotas

`GET /v1/companies/{id}/received-nfse` (filtros `from`, `to`, `q`, `page`, `pageSize`) e
`GET /v1/companies/{id}/received-nfse/{documentId}/xml`, fora da API pública, com a permissão de ver
NFS-e.

## Limites

- A empresa só recebe o que o ADN distribui ao certificado dela; notas de municípios que não mandam
  ao ADN não aparecem.
- O RGNotas ainda não registra a confirmação ou a rejeição do tomador; isso continua no portal
  nacional.
- O ZIP de vários XML existe só para as notas de compra (NF-e).
