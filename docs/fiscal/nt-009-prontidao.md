# NT 009 (NFS-e Nacional): plano de prontidão da RGNotas

Data: 2026-11-23. Escopo: mapear o impacto e preparar a virada. Este documento não muda código.

## 1. Resumo

- A RGNotas **já tem a release 1 da NT 009 implementada** (PR #121): o layout `nt009-r1`, a troca por ambiente/data (`FISCAL_DPS_LAYOUT=auto`) e os códigos 99.02 a 99.04. O que falta é **provar que funciona de ponta a ponta** e **decidir como virar em produção**, não reescrever o montador da DPS.
- O risco principal para 01/12/2026 é de **decisão e de teste**, não de código:
  1. o corte automático (`auto`) liga `nt009-r1` na produção à 00:00 de 01/12, mas não encontramos o XSD de produção da NT 009; só validamos contra o XSD de Produção Restrita 20261020;
  2. não sabemos se a Sefin continua aceitando o layout antigo depois de 30/11;
  3. nenhuma emissão nossa foi aceita pela Sefin com `nt009-r1` ainda (só testes contra o XSD).
- As releases 2 e 3 (grupos do Simples, `gPgtoVinc`, locação, notas de crédito e débito) **não estão na lib nem na RGNotas**. Dependem de XSD que ainda não foi publicado.

## 2. Fontes oficiais

- Ato Técnico Conjunto RFB/CGIBS nº 7, de 09/10/2026, aprova a NT 009 v1.01 (11/09/2026) e a NT 010: <https://www.gov.br/nfse/pt-br/noticias/publicado-o-ato-tecnico-conjunto-rfb-cgibs-no-7-aprovando-a-versao-1-01-da-nota-tecnica-009-nfs-e-e-a-nota-tecnica-010-da-nfs-e-via>
- Documentação técnica (página RTC): <https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc>
- Release 1 no ambiente de testes (releases 1 a 3 previstas para 01/12/2026): <https://www.gov.br/nfse/pt-br/noticias/cgnfs-e-informa-disponibilizadas-no-ambiente-de-testes-o-release-1-das-evolucoes-da-nota-tecnica-009>

**Divergência de versão do anexo.** O Ato aprova o leiaute no Anexo VI **V1.04.01**; a página RTC do gov.br lista o Anexo VII **v1.03.00**. Usamos V1.04.01 (é o que o Ato cita) e tratamos a página como possivelmente desatualizada. Reconferir antes do corte.

## 3. Linha do tempo

| Data | O que | Situação |
|---|---|---|
| 09/10/2026 | Ato Técnico Conjunto nº 7 aprova a NT 009 v1.01 | Certo (fonte oficial) |
| 20/10/2026 | XSD de Produção Restrita (release 1) usado pela lib | Certo (é o que a lib embute) |
| 30/11/2026 | Fim da validade do layout atual (NT 004 v2.0) | Certo |
| 01/12/2026 | Releases 1 a 3 em produção | **Esperado**: o cronograma formal ainda não saiu |
| Depois de 30/11 | O layout antigo continua aceito? | **Não encontramos**; ver perguntas abertas |
| Releases 2 e 3 | XSD, datas | **Desconhecido**; nenhum XSD encontrado |

## 4. Como a RGNotas está hoje

- **Onde o layout é escolhido:** `FISCAL_DPS_LAYOUT` (`rtc-v1.01` padrão, `nt009-r1` ou `auto`) em `api/src/infra/config/env.schema.ts:318`. A regra está em `api/src/modules/invoice/domain/fiscal/dps/dps-layout.ts` (`resolveDpsLayout`; corte padrão `2026-12-07T00:00:00-03:00` via `FISCAL_NT009_CUTOVER_AT`; decidido pelo `dhEmi` de cada nota). O mesmo resolvedor roda no montador (`dps-builder.ts:210-270`) e no cliente da lib (`api/src/infra/external/nfse/open-nfse.provider.ts:159-168`).
- **Trava de segurança:** `nt009-r1` explícito só sobe com `NFSE_SEFIN_ENVIRONMENT=restricted` (`env.schema.ts:490-502`). O layout está registrado como `restricted_and_scheduled`, e não `in_production` (`dps-layout.ts:20`).
- **Lib `open-nfse`:** cópia em `vendor/open-nfse` (fork `corvo-technology/open-nfse`, commit `e3c2ee2`), usada pela API via `file:../vendor/open-nfse`. No npm, a última versão é `0.11.1` (`next` = `0.12.0-rc.1`, de 03/11/2026); **nenhuma das duas tem a NT 009**. O fork vem de `Fm-s/open-nfse`; não achamos issue nem PR de NT 009 abertos no fork. O fork traz o XSD `schemas/1.01-prodrest-20261020` e o tipo de layout `'v1.01' | 'nt009-r1'`.
- **O que a lib faz no `nt009-r1`** (`src/nfse/build-xml.ts` e `parse-xml.ts` do fork): `finNFSe` sobe para `infDPS`; `CST` e `cClassTrib` ficam direto em `IBSCBS/valores/trib`; `vDedRed` vira `vAjusteBC`; ao ler uma NFS-e, aceita os nomes novos e antigos (`vCalcAjusteBCISSQN` entra como `vCalcDR`). **O que ela recusa:** grupo `imovel` reestruturado, `gReeRepRes` e dedução por documentos.
- Como a lib mantém o modelo antigo por dentro, o código da RGNotas continua escrevendo `gIBSCBS`, `vDedRed` etc. e a lib traduz.
- **CNPJ alfanumérico:** já tratado (`api/src/shared/fiscal/cnpj.ts:20`, `danfse-format.ts:15`).

## 5. Tabela de impacto

Legenda: esforço S (até 1 dia), M (2 a 4 dias), L (mais de 4 dias). "Dia 1" = precisa estar certo em 01/12/2026. Os números de linha são de `main` em 23/11/2026.

| # | Mudança da NT 009 | O que quebra | O que mudar (arquivo) | Esforço | Dia 1? |
|---|---|---|---|---|---|
| 1 | `CST`/`cClassTrib` sobem para `IBSCBS/valores/trib`; `gIBSCBS` vira opcional (CST 400, 410, 820 sem `gIBSCBS`) | Montador: `dps-builder.ts:355-361` monta `gIBSCBS{CST,cClassTrib}` e a lib traduz (feito). Leitura: `danfse-view.ts:333` lê `trib.gIBSCBS`; com CST sem `gIBSCBS` a classificação pode sair vazia ou estourar | Testar com NFS-e autorizada real do layout novo; tornar a leitura tolerante se a lib devolver outra forma. Hoje só existe a fixture do layout antigo (`danfse/__fixtures__/authorized-nfse.xml`) | M | **Sim** |
| 2 | `vDedRed` vira `vAjusteBC`; `vCalcDR` vira `vCalcAjusteBCISSQN`; `vCalcReeRepRes` vira `vCalcAjusteBCIBSCBS`; novo `vCalcAjusteBCLocImoveis` | Escrita: `dps-builder.ts:534-546` usa `vDedRed.vDR`, traduzido pela lib (feito). Leitura: `danfse-view.ts:488` (`vCalcDR`) funciona pelo apelido da lib; `:365` (`vCalcReeRepRes`) **não** tem apelido no parser, então o campo sai vazio; `vCalcAjusteBCLocImoveis` não é lido | Pedir no fork o apelido de `vCalcAjusteBCIBSCBS` e a leitura do campo de locação; o DANFSe mostra o campo novo só se existir | S | Sim para `vCalcDR`; o resto pode esperar |
| 3 | Códigos 99.02 a 99.04 (só pela API) | Feito: `nt009-events.ts` e recusa no layout antigo (`dps-builder.ts:272-300`). Falta provar na Sefin | Teste na Produção Restrita com cada código | S | Sim, se oferecermos esses códigos |
| 4 | Troca de layout na virada | `auto` vira para `nt009-r1` na produção às 00:00 de 01/12 mesmo sem XSD de produção publicado. Se a Sefin não estiver pronta, **todas** as notas live rejeitam. Notas em fila que cruzam a virada são decididas pelo `dhEmi` | Decidir o corte antes de 30/11 (seção 6). O runbook de rollback já existe (`runbooks/dps-layout-unsupported.md`) | S | **Sim** |
| 5 | XSD de produção | Não achamos o XSD de produção. A lib valida contra o de Produção Restrita 20261020. Se o de produção diferir, a nota falha localmente (`DPS_SCHEMA_VALIDATION_FAILED`) ou na Sefin | Quando sair: atualizar o fork, fixar commit novo em `api/package.json:92`, rodar `yarn test` e `yarn test:fiscal:integration` | M | **Sim** |
| 6 | `opSimpNac` ganha "4 - Optante Pendente" | `dps-builder.ts:365-370` só produz MEI, ME/EPP e não optante. Quem estiver "pendente" na Receita vira "não optante" na nota | Decidir se o cadastro da empresa passa a registrar "pendente"; hoje não existe esse estado. Depende de a Receita expor isso (pergunta aberta) | M | Não, enquanto não houver o estado |
| 7 | Simples: `regApIBSCBSSN` (0-1; 1/2/3), `cAtvSN`, `vReceitaBrutaSN`, `gTribSN` | Nada disso é montado (`regApTribSN` fica em `dps-builder.ts:432-440`). Se virarem obrigatórios para MEI/Simples, toda nota deles rejeita | Só planejar: precisa do XSD das releases 2/3 e da lib. Pedir confirmação do que é obrigatório | L | Não sabemos (ver perguntas) |
| 8 | `indFinal` volta; `indDest` e `dest` sobem para `infDPS` | Hoje `indDest` é fixo em `TomadorEhDestinatario`, dentro de `IBSCBS` (`dps-builder.ts:358`), e `indFinal` não é preenchido (limitação já documentada). O XSD 20261020 ainda tem `indDest` em `IBSCBS` (a lib valida assim), então isso parece ser de release posterior | Acompanhar as releases 2 e 3. Nova pergunta ao cliente: consumidor final? | M | Não (parece release 2/3) |
| 9 | `finNFSe` ganha 1=crédito e 2=débito; `tpNFSeDebito`, `tpNFSeCredito`, `gIBSCBSAjuste` | Sem data. A RGNotas só emite `finNFSe=0` (`dps-builder.ts:356`) | Funcionalidade nova (nota de crédito/débito): spec própria | L | **Não**, pode esperar |
| 10 | `gPgtoVinc` (novo); `verCalcIBSCBS` na NFS-e | Não montamos `gPgtoVinc`. `verCalcIBSCBS`: nada na RGNotas lê | Só quando houver XSD; avaliar se vai no DANFSe | M | Não |
| 11 | Grupo `imovel` reestruturado; locação (`gReeRepRes` some) | A lib recusa `imovel`/`gReeRepRes` no `nt009-r1`. A RGNotas não preenche esses grupos hoje, então nada quebra; só bloqueia locação futura | Esperar a lib; ligado aos códigos 99.03 | M | Não |
| 12 | CNPJ alfanumérico | Já em produção desde 10/08/2026 e já tratado | Nada | - | - |
| 13 | Conciliação com a NFS-e autorizada | `reconcile.ts:52` lê `infNFSe.IBSCBS.totCIBS`; o parser da lib não mudou esse bloco no release 1 | Rodar com NFS-e real do layout novo; se `totCIBS` mudar, ajustar | S | Sim (teste) |
| 14 | Sincronização do portal | `portal-sync` só lê **eventos** (`parseEventoXml`, `portal-event.ts:39`). Sem impacto direto esperado no release 1 | Rodar um evento (cancelamento) na Produção Restrita | S | Sim (teste) |
| 15 | Docs | `limitations.md` ainda dizia que a NT 009 não era suportada; spec falava em V1.04.00 | Corrigido neste PR | S | - |

**Fixtures e testes.** O montador tem testes de XML contra os dois XSDs (`dps-builder.spec.ts`, `dps-layout.spec.ts`, `rtc-env.spec.ts`). Falta uma NFS-e **autorizada** do layout novo (para DANFSe e conciliação) e um teste de ponta a ponta na Produção Restrita (`api/test/fiscal-dps-emission.e2e-spec.ts` usa só transporte simulado).

### Os 5 itens do dia 1

1. **Decidir o corte de 01/12 e confirmar o que a Sefin aceita** (itens 4 e 5): S.
2. **Emitir de verdade na Produção Restrita com `nt009-r1`** (itens 3, 13 e 14) e guardar o XML autorizado: M.
3. **DANFSe e conciliação com NFS-e autorizada no layout novo** (itens 1 e 2): M.
4. **Atualizar o fork da lib para o XSD de produção** assim que sair (item 5): M.
5. **Ensaiar o rollback por variável de ambiente** (já existe; falta ensaio com o time): S.

## 6. Plano de virada proposto

**Chave de layout (já existe):** `FISCAL_DPS_LAYOUT` e `FISCAL_NT009_CUTOVER_AT`. Não precisamos de uma flag nova.

1. **Agora até 30/11 (Produção Restrita).** Subir um ambiente com `NFSE_SEFIN_ENVIRONMENT=restricted` e `FISCAL_DPS_LAYOUT=nt009-r1`. Emitir notas com o certificado real da empresa de teste: serviço comum de MEI, de Simples ME/EPP, de regime normal, um código 99.02 a 99.04, cancelamento e substituição. Guardar cada XML autorizado como fixture, gerar o DANFSe e conferir a conciliação.
2. **Antes de 30/11.** Com o resultado, escolher uma posição para a produção:
   - **A (mais segura):** manter `rtc-v1.01` fixo e adiar `FISCAL_NT009_CUTOVER_AT` para uma data futura. Só vale se a Sefin ainda aceitar o layout antigo depois de 30/11.
   - **B:** deixar `auto` com corte em `2026-12-01T00:00:00-03:00`. Só vale se o XSD de produção for compatível com o de 20261020.
3. **01/12.** Se B: emitir uma nota real logo após a meia-noite e acompanhar as rejeições (`rgnotas.fiscal.dps.validation.failed.total` e `DPS_SCHEMA_VALIDATION_FAILED`) na primeira hora.
4. **Rollback (sem deploy).** Definir `FISCAL_DPS_LAYOUT=rtc-v1.01` ou adiar `FISCAL_NT009_CUTOVER_AT` e reaplicar o ambiente à API e ao worker. Só ajuda se o layout antigo ainda for aceito; se não for, o caminho é corrigir à frente. Por isso a pergunta 1 abaixo é a mais importante.
5. **Notas que cruzam a virada.** O layout é escolhido pelo `dhEmi` de cada nota. Uma nota na fila com `dhEmi` de 30/11 reenviada em 01/12 segue no layout antigo e pode ser recusada. Combinar com o time esvaziar a fila antes da meia-noite de 30/11.

## 7. Perguntas abertas

1. **O layout antigo (NT 004 v2.0) continua aceito depois de 30/11?** Por quanto tempo? Decide entre A e B.
2. **Existe XSD de produção da NT 009?** É igual ao de Produção Restrita 20261020? Qual commit fixar no fork?
3. **Anexo VI V1.04.01 ou Anexo VII v1.03.00?** Qual é o vigente (divergência entre o Ato e a página RTC)?
4. **O que as releases 2 e 3 exigem do MEI/Simples?** `regApIBSCBSSN`, `cAtvSN`, `vReceitaBrutaSN` e `gTribSN` são obrigatórios? Desde quando?
5. **"Optante Pendente" (`opSimpNac=4`):** como a empresa entra nesse estado e como a RGNotas fica sabendo?
6. **Aceitação por município:** todos os municípios que atendemos adotam a NT 009 em 01/12?
7. **Quando sai o cronograma formal?** Há risco de a data mudar?
8. **Notas de crédito e débito:** algum cliente pede? Se não, ficam fora do roteiro até haver data.
9. **Tolerância do grupo IBS/CBS** (orientação CGNFS-e de 07/08/2026, até 31/12/2026): vale também para o layout novo?
10. **Certificado A1 de teste ativo** para o ensaio da seção 6?

## 8. Decisão de 25/11/2026

O dono decidiu **manter o layout `rtc-v1.01`** (o atual) em 01/12/2026. A troca para `nt009-r1` só acontece depois que o XSD oficial de produção for publicado e testado na Produção Restrita. A tolerância vai até 31/12/2026. Os lembretes ficam em [`fiscal-dates.json`](fiscal-dates.json).

## 9. Atualização de 02/12/2026

Respostas às perguntas da seção 7, conforme o portal oficial da NFS-e:

- **Pergunta 1 (layout antigo):** a produção continua na **NT 004 + NT 007** até as releases da NT 009 entrarem em produção. O CGNFS-e recomenda manter as emissões na NT 004 até lá. Não achamos data de fim de aceitação do layout antigo. Fonte: <https://www.gov.br/nfse/pt-br/noticias/nfs-e-nacional-confira-oas-rientacoes-sobre-leiaute-em-producao-regras-de-preenchimento-de-ibs-cbs-e-status-da-nota-tecnica-009>
- **Pergunta 7 (cronograma):** a data mudou. Pela notícia de 27/11/2026, as **releases 1, 2 e 3 entram em produção em 07/12/2026** e a **release 4 (Simples Nacional, item 2.4) em 24/12/2026**. Fonte: <https://www.gov.br/nfse/pt-br/noticias/cgnfs-e-informa-disponibilizado-no-ambiente-de-testes-o-release-2-das-evolucoes-da-nota-tecnica-009>
- **Pergunta 2 (XSD):** o pacote vigente da Produção Restrita é o de **20261124** (cobre a release 2: `indDest`/`dest` em `infDPS` etc.). O vendor `open-nfse` já valida o layout `nt009-r1` contra ele (`vendor/open-nfse/schemas/1.01-prodrest-20261124`, idêntico ao pacote oficial baixado em 02/12/2026). Não há XSD de produção separado publicado.
- **Pergunta 3 (anexo):** a página RTC lista agora o Anexo VI **v1.04.01** e o Anexo VII **v1.03.00**, os dois como NT 009 v1.01. Não há mais divergência.
- **Pergunta 9 (tolerância IBS/CBS):** o ADN **não rejeita** a falta do grupo IBS/CBS; se o grupo for informado, todos os campos ficam obrigatórios. O Ato Conjunto RFB/CGIBS nº 7/2026 (DOU de 13/11/2026) adiou a obrigatoriedade na NFS-e de 01/12/2026 para **01/01/2027** e **01/03/2027**, conforme o serviço. Fonte: <https://www.gov.br/nfse/pt-br/noticias/cgnfs-e-informa-ato-conjunto-rfb-cgibs-no-7-2026-atualiza-o-cronograma-de-obrigatoriedade-de-emissao-da-nfs-e-para-ibs-e-cbs>

Mudanças feitas:

- O corte padrão de `FISCAL_NT009_CUTOVER_AT` passou de `2026-12-01T00:00:00-03:00` para **`2026-12-07T00:00:00-03:00`**. Só vale com `FISCAL_DPS_LAYOUT=auto`; o padrão continua `rtc-v1.01`.
- A decisão da seção 8 continua: trocar o layout só depois de testar `nt009-r1` na Produção Restrita.

Ainda em aberto: os grupos da release 3 (condomínios, representantes, série na chave) e da release 4 (Simples Nacional) não estão no montador, e partes do `nt009-r1` ainda recusam a montagem (`comExt`, `imovel`, dedução por documentos, `gReeRepRes`; ver `vendor/open-nfse/src/nfse/build-xml.ts`).

## 10. NT 009 v1.02 (conferido em 02/12/2026)

A página RTC traz a **NT 009 v1.02 (23/10/2026)** com o **Anexo VI v1.04.02** (a seção 9 ainda citava a v1.01 e o Anexo VI v1.04.01). A notícia de 25/11/2026 (atualizada em 27/11) mantém o cronograma: releases 1 a 3 em produção em **07/12/2026** e release 4 em **24/12/2026**. Fontes: <https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/nt-009-se-cgnfse-v1-02.pdf> e <https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/anexovi-leiautesrn_rtc_ibscbs-v1-04-02-nt009.xlsx>

Diferenças do Anexo VI v1.04.01 para o v1.04.02, e o efeito na RGNotas:

| Item da NT | Mudança | Efeito |
|---|---|---|
| 2.17 | A chave da NFS-e passa a ter a **série da DPS (5)** e um **código aleatório de 4 posições, que pode ter letras**, no lugar do código numérico de 9. Continua com 50 posições. | **Corrigido.** A lib recusava letras nessas posições: o cancelamento e a substituição (Id do pedido de evento), a consulta pela chave e o DANFSe oficial falhariam para notas da release 3. O padrão agora fica em `vendor/open-nfse/src/nfse/chave-acesso.ts` e aceita os dois formatos. Ele também corrige o CNPJ alfanumérico na consulta e no DANFSe: o padrão antigo, copiado do `TSChaveNFSe`, esperava letras nas posições 7–20, e o CNPJ fica nas posições 10–23. Banco (`varchar(60)`) e API não validam o formato. |
| 2.18 | Grupo `emitRepres` na NFS-e (gerado pela Sefin quando quem emite é representante ou procurador). | Nada a fazer: o leitor ignora o grupo e o DANFSe sai normal (testado com uma NFS-e autorizada com o grupo). |
| 2.3 (ajuste) | Em `docAjusteBC/fornec`, o endereço passa para `fornec/end` (`xLgr`, `nro`, `xCpl`, `xBairro`, `fone`, `email`). | Nada a fazer agora: a dedução por documentos ainda é recusada na montagem do `nt009-r1`. |
| 2.19 | Reordenação de `xTpDesconto`/`vDesconto` em `condominios/gDesconto`. | Nada a fazer: o grupo de condomínios não está no montador. |
| 2.20 | `tpOper` deixa de valer para cessão onerosa e arrendamento de imóvel (art. 254, III); fica só para administração e intermediação (art. 254, IV). | Nada a fazer no código: o `tpOper` vem de quem chama a API. |

Ainda sem XSD publicado: release 3 (condomínios, notas de ajuste e o novo formato da chave no `TSChaveNFSe`) e release 4 (Simples Nacional).

## 11. Situação em 03/12/2026 e roteiro de teste antes de 07/12

Conferido no portal da NFS-e em 03/12/2026:

- Nenhuma notícia nova depois de 27/11/2026. O cronograma continua: releases 1 a 3 em produção em **07/12/2026**, release 4 em **24/12/2026**.
- A página de Produção Restrita ainda traz o pacote **"Esquemas XSD Produção Restrita 20261124"** (o mesmo de `vendor/open-nfse/schemas/1.01-prodrest-20261124`). A página "Documentação Atual (Produção)" ainda traz o pacote v1.01 de 09/02/2026 (NT 004). Não saiu XSD de produção da NT 009 nem XSD da release 3 ou 4.
- Os testes do layout `nt009-r1` na lib passam contra o XSD 20261124, inclusive a DPS do Simples/MEI sem o grupo `IBSCBS` (`vendor/open-nfse/src/nfse/layout-nt009.test.ts`).

O que falta é uma nota **autorizada pela Sefin** no layout `nt009-r1`. Com `FISCAL_DPS_LAYOUT=auto`, a nota de teste (ambiente de teste do painel ou chave `rgnotas_test_`) vai para a Produção Restrita no `nt009-r1`, e a produção continua no `rtc-v1.01` até o instante de `FISCAL_NT009_CUTOVER_AT`. **Decisão do dono (03/12/2026): não emitir em produção no layout novo durante o teste.** Por isso o teste adia o corte para uma data distante; a produção só muda quando o dono trocar essa data.

Roteiro (feito pelo dono, na VPS e no painel):

1. Na VPS, mudar no `.env` da API `FISCAL_DPS_LAYOUT=auto` e `FISCAL_NT009_CUTOVER_AT=2027-01-01T00:00:00-03:00` e recriar `api` e `worker`. Essa mudança não vai para o repositório.
2. No painel, trocar para o ambiente **Teste**. A empresa do ambiente de teste é separada da de produção e precisa do certificado A1 enviado nela.
3. Emitir uma NFS-e de teste de valor baixo, com tomador CNPJ e o código de serviço padrão da empresa.
4. Resultado esperado: nota autorizada, chave de 50 posições, XML com a DPS `versao="1.01"` e `indDest` dentro de `infDPS`. Guardar o XML autorizado (sem dados de clientes reais) como fixture e registrar a data e o resultado em [`homologation.md`](homologation.md).
5. Cancelar a nota de teste, para provar também o evento no layout novo.
6. Se a nota for autorizada, o dono decide quando a produção troca de layout, ajustando `FISCAL_NT009_CUTOVER_AT` (por exemplo, para o dia seguinte à virada da Sefin). Se for rejeitada, voltar para `FISCAL_DPS_LAYOUT=rtc-v1.01`, recriar `api` e `worker` e trazer o código e a mensagem da rejeição.

Se o teste não for feito até 07/12, manter `rtc-v1.01`. O portal não diz até quando a produção aceita o layout da NT 004 depois da virada, então isso tem que ser acompanhado.


## Atualização de 22/12/2026: release 4

O XSD da release 4 (Simples Nacional, item 2.4) não foi publicado até 22/12/2026, nem no portal da NFS-e nem no fork `open-nfse`; o mais novo continua sendo o da Produção Restrita de 24/11/2026. A produção da RGNotas segue no layout `rtc-v1.01`, que não tem os grupos da release 4, então a data de 24/12 não quebra a emissão. Os grupos entram no montador quando o XSD sair. Lista completa da virada: [`virada-2027.md`](virada-2027.md).

## 12. Esquemas XSD v1.02 (publicados em 08/12/2026, conferido em 22/12/2026)

A página "Documentação atual" do portal traz `esquemas-xsd-v1.02-20261208.zip`. Comparado com o XSD que usamos (`vendor/open-nfse/schemas/1.01-prodrest-20261124`):

| Mudança | Impacto na RGNotas |
| --- | --- |
| `versao` passa a aceitar só `1.02` | Nenhum hoje: seguimos enviando 1.01. Virar exige trocar o esquema e o atributo no montador da DPS. |
| Chave da NFS-e muda a formação: série da DPS (5) + código alfanumérico aleatório (4) no lugar do código numérico (9). Continua com 50 posições, mas pode ter letras | Guardamos a chave como texto (`varchar(60)`) e não validamos só dígitos na API nem no painel; o único `^\d{50}$` está num teste do cliente falso da lib. Ids de evento e de pedido de registro seguem o mesmo formato novo. |
| Novo grupo opcional `emitRepres` (representante do emitente: `indRepresentacao` 1 a 3 e CNPJ/CPF) | Não usamos; opcional. |
| `trib` passa a ser opcional num dos grupos de serviço | Não afeta: sempre enviamos. |
| `gAjusteBCLocImoveis` cai de até 1000 para até 10 ocorrências | Não montamos esse grupo. |
| Ordem de `xTpDesconto` e `vDesconto` trocada no desconto de condomínio | Não montamos esse grupo. |
| Id da DPS | Sem mudança. |

**Preparação no código (27/12/2026).** O pacote oficial foi copiado para `vendor/open-nfse/schemas/1.02-20261208` e entrou no bundle da lib pelo gerador `vendor/open-nfse/scripts/generate-schemas.mjs`, que reproduz o arquivo antigo sem diferença. O novo layout `nt009-v1.02` monta o mesmo XML do `nt009-r1` com `versao="1.02"` e valida contra o XSD v1.02. Ele só é usado com `FISCAL_DPS_LAYOUT=nt009-v1.02`, e só na Produção Restrita (a configuração recusa outra combinação e o `auto` nunca escolhe ele). A leitura da chave nova, com letras, já funcionava (`REGEX_CHAVE_ACESSO_NFSE` aceita letras, e guardamos a chave como texto). Os eventos (cancelamento e substituição) continuam em `versao="1.01"`; confirmar no ensaio se a Sefin aceita isso depois da virada. Para virar em produção, quando sair a data: ensaiar na Produção Restrita com `nt009-v1.02` (seção 13), tirar a trava de ambiente em `env.schema.ts` e `dps-builder.ts` e trocar a configuração.

**Não há os grupos do Simples Nacional da release 4** (`regApIBSCBSSN`, `cAtivSN`, `gTribSN`, `vReceitaBrutaSN`) neste pacote. O aviso semanal `scripts/check-nfse-xsd.sh` (workflow `nfse-xsd`) abre uma issue quando aparecer um pacote novo nas páginas de documentação; a lista conhecida está em `docs/fiscal/nfse-xsd-known.txt`. Falta a data de obrigatoriedade da v1.02: acompanhe as notícias do portal antes de virar.

## 13. Ensaio do `nt009-r1` na Produção Restrita

`api/scripts/nt009-rehearsal.mjs` faz o ensaio de ponta a ponta pela API pública, só com chave `rgnotas_test_`:

1. Suba a API com `FISCAL_DPS_LAYOUT=nt009-r1` (ou `auto` depois do corte) e uma empresa com certificado A1 pronta para emitir em teste.
2. Rode:

   ```bash
   RGNOTAS_API_KEY=rgnotas_test_... RGNOTAS_COMPANY_ID=<id da empresa> RGNOTAS_REHEARSAL_OUT=/tmp/ensaio node api/scripts/nt009-rehearsal.mjs
   ```

3. O script emite uma nota de R$ 1,00, espera a autorização, confere a chave (50 posições), baixa o XML (confere `versao` e o grupo `IBSCBS`) e o DANFSe em PDF, consulta a nota de novo e cancela. Cada passo sai como `OK` ou `FALHA`; o código de saída é 1 se algum falhar.
4. Abra o PDF guardado e confira o DANFSe a olho (campos do IBS/CBS, chave, QR Code). Registre a data e o resultado na tabela de `docs/fiscal/homologation.md`.

Só depois de um ensaio com os 10 passos `OK` vale decidir a virada do layout em produção.
