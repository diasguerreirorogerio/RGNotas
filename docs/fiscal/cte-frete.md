# CT-e de frete

A página "CT-e de frete" (`/app/products/freight`, botão na tela de notas de compra) mostra os CT-e
em que a empresa aparece: tomadora (quem paga o frete), remetente, destinatária, expedidora ou
recebedora.

## De onde vêm

O RGNotas consulta a "Distribuição de DF-e de interesse dos atores do CT-e" (`CTeDistribuicaoDFe`,
NT 2015.002) do Ambiente Nacional com o certificado A1 da empresa:

- pedido `distDFeInt` versão 1.00 no namespace do CT-e, dentro de `cteDistDFeInteresse/cteDadosMsg`;
- só por NSU (`distNSU/ultNSU`): o CT-e não tem consulta por chave nesse serviço;
- lotes de até 50 documentos, sempre o XML completo (`procCTe` e `procEventoCTe`), sem manifestação
  antes;
- o Ambiente Nacional guarda os documentos por cerca de 3 meses;
- depois de "nada novo" (137) ou de bloqueio por consumo indevido (656), a próxima consulta espera
  uma hora, como na distribuição da NF-e.

Endereços: `https://hom1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx`
(homologação) e `https://www1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx`
(produção). O formato foi conferido em fontes de terceiros (resumos da NT 2015.002 e o envelope que
o projeto ACBr usa), não no serviço real: vale um teste em homologação antes da produção.

## O que a tela faz

- "Buscar agora" lê o que há de novo, no máximo cinco lotes por vez, e respeita a espera de uma hora.
- "Buscar novos CT-e sozinho, de hora em hora" liga a busca automática (minuto 37 de cada hora, no
  worker). Desligada por padrão.
- A lista mostra transportadora, número, trajeto, quem paga, valor do frete, situação e eventos, com
  o XML do CT-e e de cada evento. O filtro "só os fretes que esta empresa paga" compara o CNPJ do
  tomador com o da empresa.
- Os eventos dos CT-e entram no painel de eventos, com o modelo "CT-e".

A produção segue a mesma chave da NF-e (`NFE_PRODUCTION_ENABLED`): enquanto ela estiver desligada, a
busca roda só em homologação.

## Tabelas

`freight_notes`, `freight_note_events` e `freight_note_sync_states`, com isolamento por conta (RLS),
criadas pela migração `1797100000000-AddFreightNotes`.

## Rotas

Fora da API pública: `GET /v1/companies/{id}/freight-notes`, `POST .../sync`, `PUT .../auto-sync`,
`GET .../{noteId}/xml` e `GET .../events/{eventId}/xml`.
