# Limitações fiscais e cenários não homologados

Este documento lista o que o RGNotas ainda **não cobre** ou **não homologou**. As seções 1 a 6 são da NFS-e (FiscalEngine); a seção 7 é a NF-e e a NFC-e. Os "Planos" e "Specs" citados nas seções antigas são etapas de construção já entregues; o que vale é o que está escrito em cada linha.

Este documento registra, de forma explícita, o que **ainda não foi homologado**
neste estágio e quais decisões seguem pendentes de confirmação humana. Nada
aqui foi validado contra a **Calculadora RTC oficial** nem contra o ambiente de
**Produção Restrita** da NFS-e nesta etapa.

## 1. Cenários bloqueados / não exercitados de ponta a ponta

| Cenário | Situação | Motivo |
| --- | --- | --- |
| **IBS/CBS no regime regular (2026), modo `block`** | Bloqueado por design | O adaptador real da Calculadora RTC (Spec 3) existe, mas só é ligado quando `RTC_CALCULATOR_URL` está configurada. Sem ela a porta fica em `UnconfiguredRtcCalculator`, que devolve `TAX_CALCULATION_UNAVAILABLE` e, em modo `block`, a emissão é recusada. |
| **Lote e validade (`rastro`)** | Suportado | Até 500 lotes por item, na NF-e e na NFC-e. A tela aceita um lote por item. Não geramos o grupo `med` (código ANVISA e preço máximo) dos medicamentos, nem controlamos estoque por lote. |
| **DIFAL (EC 87/2015, LC 190/2022)** | CRT 3 apenas | NF-e de regime normal para consumidor final não contribuinte de outro estado: `ICMSUFDest` com a alíquota do destino informada no item (`pICMSUFDest`), FCP opcional e base única ou dupla (`difalBase`); interestadual = `pICMS` do item (4, 7 ou 12). Não há tabela de alíquotas por estado, nem DIFAL para o Simples, nem cálculo com IPI na base. Só pela API e pelo MCP. Não testado contra a SEFAZ. |
| **ICMS-ST cobrado pelo emitente (CSOSN 201/202, CST 10)** | Calculado pelo MVA (`modBCST` 4) | O cliente informa `pMVAST` (já ajustado na venda interestadual), `pICMSST` e `pICMS` da operação própria; o RGNotas calcula `vBCST` e `vICMSST` e soma a ST no `vNF`. Não calcula FCP-ST, MVA ajustado, pauta (`modBCST` 5) nem preço tabelado; a prévia do cálculo não mostra a ST; só NF-e. Não testado contra a SEFAZ. |
| **Valor líquido (NT 2026.008)** | **Desligado por padrão** (`NFE_NET_VALUE=omit`) | Com `send`, os itens levam `vUnComLiq`/`vProdLiq` e o total `vProdLiqTot` (schema PL_010i v1.02). Simples e MEI: o preço. Regime normal: preço menos ICMS (com `pRedBC`) e PIS/COFINS por alíquota; ICMS-ST, IPI e IBS/CBS não entram. Regra a confirmar com o contador; obrigatoriedade (I11c-10) sem data. O grupo `ICMSPrevistoPagtoAntecip` não é gerado: só vale para nota de débito tipo 06 e compra governamental. |
| **Simples Nacional em 2027 (opção pelo regime regular)** | Regra carregada; cálculo de valores bloqueado | A data de efeito (`simples.ibscbs-effective`, 01/01/2027) está carregada e a estratégia do Simples já trata a opção pelo regime regular (IBS/CBS ficam `REQUIRED`; o ISS segue no DAS). O que bloqueia é a Calculadora RTC, que ainda não tem as alíquotas de 2027 (ver a limitação de competência 2027 mais abaixo). O MEI não tem essa opção no código: sempre `NOT_APPLICABLE`. Sem a opção, Simples e MEI emitem em 2027 sem destacar IBS/CBS, decisão reaberta (ver `mvp-mei-simples-pendencias.md`, P2). Preparado e desligado por padrão: com "Informar IBS/CBS na NFS-e a partir de 2027" (`ibsCbsSimplesDeclaration`) no perfil fiscal, a DPS de 2027 leva o grupo `IBSCBS` só com `CST` e `cClassTrib` do serviço, sem valores; as escolhas que esperam o contador estão em P2. |
| **ISS com regime `FIXED`** | Não exercitado | O resolvedor de ISS trata `NORMAL`/`EXEMPT`; o caso `FIXED` (alíquota fixa municipal) precisa da tabela/alíquota do município e de homologação contra o município de referência. |
| **Salão-parceiro (`PARTNER_SALON`)** | `FISCAL_REVIEW_REQUIRED` | A regra do Ato Conjunto RFB/CGIBS nº 4/2026 para salões de beleza com parceiros exige conferência das alíneas/ofícios específicos. O motor marca revisão manual em vez de presumir classificação. |
| **Dedução declarada pelo emitente (`deduction`)** | Implementado, **não homologado** | O emitente informa em `deduction` um valor a abater da base do ISS. Ele vai na DPS em `vDedRed/vDR` (validada contra o schema RTC v1.01) e a base do ISS passa a ser `gross − discount − deduction`. A base das retenções federais **não** muda. O RGNotas não confere se a dedução é permitida para o serviço ou município. Ver `docs/fiscal/declared-deduction.md`. |
| **Mercadorias / operação `GOODS`/`MIXED` na NFS-e** | `OPERATION_DOCUMENT_UNSUPPORTED` | A NFS-e cobre **serviços** (LC 116). Operação com mercadoria ou mista não vira NFS-e: a mercadoria é emitida como NF-e ou NFC-e (seção 7). |

## 2. O que NÃO foi homologado nesta etapa

- **Nenhum cenário** foi executado contra a **Calculadora RTC oficial** (adaptador real = Spec 3).
- **Nenhum cenário** foi executado contra a **Produção Restrita** da NFS-e nacional.
- **Goiânia e Anápolis, regime normal**: empresas do Lucro Presumido ou Real dessas cidades emitem no webservice da prefeitura (ISSNet, leiaute nacional), desligado por padrão (`NFSE_ISSNET=off`). O envio, a consulta e o cancelamento nunca foram testados contra a prefeitura; MEI e Simples seguem na Sefin. Ver [`nfse-goiania-anapolis.md`](./nfse-goiania-anapolis.md).
- Os valores de **2026** (CBS 0,9% / IBS 0,1%, dispensa de recolhimento) foram lidos das fontes oficiais (LC 214/2025 art. 343/346/348) e registrados em `docs/fiscal/rules-verification.md`, mas **não** validados fim a fim pelo sistema nacional.
- **Dedução `vDedRed/vDR`** (`deduction`): nenhuma nota com dedução foi enviada à **Produção Restrita**. Não se sabe se o município ou o sistema nacional aceitam a dedução sem exigir os documentos (`documentos`/`docDedRed`) nem se algum município a rejeita. Uma rejeição chega ao usuário em `lastErrorCode`/`lastErrorMessage`.
- **IBS/CBS com dedução**: a Calculadora RTC tem `vCalcDedRedIBSCBS` (locação de imóveis e serviços médicos) e `vCalcReeRepRes` (reembolso de bens de terceiros), que são hipóteses específicas; a dedução genérica `deduction` **não** é enviada a eles, então a base de IBS/CBS **não** é reduzida (conservador — nunca sub-exige). O Sefin pode calcular de outra forma.
- **Arredondamento**: a convenção interna (`HALF_UP`, 2 casas) não tem respaldo estatutário lido — é convenção de código pendente de confirmação fiscal.
- **`specificCategoryServiceCodes`** (categorias específicas do Ato Conjunto RFB/CGIBS nº 4/2026, alterado pelo nº 7/2026) ficou **vazio**: o ato define as categorias por **subitens da LC 116** (1.03, 1.05, 1.09, 16.01) e por natureza da operação (plataformas digitais, bens imateriais, condomínio, locações), não por códigos cTribNac de 6 dígitos. Efeito: todos os serviços seguem a regra **geral** a partir de 01/10/2026 (conservador — nunca sub-exige). Pendência: os subitens correspondem ao início do código de 6 dígitos (1.03 = `0103..`), mas a regra atual compara o código inteiro e não sabe se o serviço "também é sujeito ao ISS"; por isso não foi preenchida.

## 3. Decisões humanas pendentes

- **D1 — `FISCAL_IBSCBS_UNAVAILABLE_MODE`**: manter `block` (padrão atual, não emite sem IBS/CBS) ou operar em `warn` (emite com warning durante a tolerância até 31/12/2026, data de fonte secundária: veja a nota abaixo)? Definição de operação, não de código.
- **D2 — Aprovação de perfil fiscal em produção**: quem pode `approve` um `company_fiscal_profile` / `company_service_tax_profile` no ambiente `live` (papel/`RequirePermission`)? Hoje o fluxo existe mas o papel autorizado não está definido.
- **D3 — Categorias específicas do Ato Conjunto nº 4/2026 (alterado pelo nº 7/2026)**: mapear os subitens 1.03, 1.05, 1.09 e 16.01 (01/03/2027) e as demais naturezas para códigos internos quando houver equivalência oficial. O dia 01/12/2026 deixou de existir: o Ato Conjunto nº 7/2026 escalonou essas categorias em 01/01/2027 e 01/03/2027.

**Nota sobre "31/12/2026":** a tolerância "até 31/12/2026" vem da orientação da CGNFS-e de 07/08/2026 e de fontes secundárias; nenhum ato lido a repete. A ausência do grupo IBS/CBS hoje não rejeita a NFS-e, e a validação prevista para 03/08/2026 foi adiada sem nova data (nota do CGIBS/RFB). Trate 31/12/2026 como referência, não como prazo legal.

- **D4 — IBS/CBS com dedução**: confirmar se e como a dedução declarada também reduz a base de IBS/CBS e, se sim, em qual campo da Calculadora RTC/DPS. Hoje não reduz.

## 4. Evolução dos planos

O cálculo pré-emissão (`POST /v1/invoices/calculate`, Plano 4) reutiliza a
permissão `nfse.invoices.issue`. O adaptador RTC, o DpsBuilder com o grupo IBSCBS,
a conciliação e a validação de catálogos foram entregues no Plano 3 (seção 5).

## 5. Plano 3 / Spec 3 — Calculadora RTC, DPS e conciliação

Data: 2026-10-15 · Escopo: `feat/rtc-dps-reconciliation`.

### 5.1 Nada foi homologado contra a Sefin
- **Produção Restrita da Sefin: não executado.** A emissão com DPS pronta foi exercitada apenas contra um transporte simulado (`MockAgent` + `NfseClientFake` do SDK) em `api/test/fiscal-dps-emission.e2e-spec.ts`. Isso prova o comportamento do cliente (assinar sem transmitir, timeout ⇒ consulta antes de reenviar, `Retry-After`, rejeição permanente, XSD), **não** que a Sefin aceita a DPS gerada. Sem certificado A1 de teste não há como marcar nada como homologado.
- A Calculadora foi validada contra a versão `1.7.2/V0073` em ambiente local (fixtures reais em `docs/fiscal/rtc/fixtures`). O teste de contrato `rtc-integration` só roda com `RTC_CALCULATOR_URL`.

### 5.2 Calculadora RTC
- **Competência ≥ 2027-01-01 (regime regular): bloqueada.** O motor exige alíquotas nominais que a base dele ainda não tem; sem elas responde 422 e a RGNotas devolve `TAX_RATE_NOT_FOUND` (não retryable). Com alíquotas informadas o motor calcula, mas marca `calculoSimulado: true`, que a RGNotas rejeita. Nenhuma alíquota é estimada.
- Diferimento (`gDif` com valor ≠ 0) em qualquer componente ⇒ `TAX_CALCULATION_UNSUPPORTED` (não mapeado).
- A ferramenta se declara **beta**; o grupo de endpoints de NFS-e também. O pacote oficial não traz arquivo de licença (decisão **E1**); o jar e o banco não são versionados no repositório.
- Partida do serviço ~4 min e ~714 MiB: o healthcheck usa `start_period: 420s`. Atualizações de versão são manuais (`runbooks/rtc-update.md`); o workflow semanal só avisa.
- A validação de NBS/CST/cClassTrib/cIndOp consulta o motor com a data da competência; com o motor fora do ar o erro é retryable (a invoice não é rejeitada na hora).

### 5.3 DPS (`DpsBuilder`)
- Só o layout `rtc-v1.01` está em produção (o `nt009-r1` fica restrito à Produção Restrita até o corte); layout não registrado ⇒ `DPS_LAYOUT_UNSUPPORTED`. **A NT 009 release 1 (leiaute V1.04.01) só roda no layout `nt009-r1`; ver [`nt-009-prontidao.md`](./nt-009-prontidao.md). Releases 2 e 3 não são suportadas.**
- O grupo `IBSCBS` é apenas declaratório (`finNFSe`, `cIndOp`, `indDest`, CST e cClassTrib). `indFinal`, `tpOper`, `dest`, `imovel`, `gRefNFSe` e `tpEnteGov` **não** são preenchidos sem dado confirmado; se o XSD exigir algum deles em um cenário, a DPS falha por `DPS_SCHEMA_VALIDATION_FAILED` em vez de ser preenchida por suposição.
- `vTotTrib` (total aproximado de tributos) segue zerado para todos os regimes (comportamento herdado); `regApTribSN` segue `1` (tributos federais e municipais pelo Simples) por padrão e não é configurável por empresa.
- A numeração DPS é reservada antes da montagem; quando o builder rejeita (layout/schema) o número fica consumido e associado à invoice, nunca devolvido à sequência.

### 5.4 Conciliação
- Tolerância de R$ 0,01 por tributo é uma política interna **pendente de confirmação fiscal (E3)**.
- Compara ISS (valor e base), CBS, IBS (UF, município e total) e a base de IBS/CBS; o valor líquido é apenas registrado.
- Divergência não altera a nota (status, XML e snapshot ficam intactos); o encaminhamento é humano (`runbooks/reconciliation-divergence.md`).

### 5.5 Fora do alcance deste plano (ver `docs/fiscal/mvp-mei-simples-pendencias.md`)
Regra de MEI/Simples a partir de 01/01/2027, checagem de adesão do município ao Emissor Nacional, `regApTribSN` configurável, roteiro de teste na Produção Restrita, validação com contador (totais aproximados, retenção de ISS, serviços permitidos ao MEI).

## 6. Cálculo pré-emissão (Plano 4)

- `POST /v1/invoices/calculate` está sempre disponível para API key/sessão
  autenticada com `nfse.invoices.issue`. Usa o mesmo rate limit HTTP autenticado
  dos outros endpoints (padrão 300/min por chave/sessão e 600/min por tenant), além de 120/min por tenant na rota.
- Aceita competência futura sem `options.type`, preservando o horizonte de
  `OUTBOX_SCHEDULE_MAX_DAYS` (15 dias por padrão). Não cria agendamento e resolve
  os perfis vigentes na competência. Não amplia o horizonte do `POST /invoices`.
- `ready` é cálculo pré-emissão; não valida certificado, prontidão de emissão ou
  aceite da Sefin. Os valores podem divergir na autorização. Não substitui
  homologação nem aconselhamento do responsável fiscal.
- Falhas fiscais esperadas retornam 200 `blocked` com dados parciais e
  `pendingFields`; falhas INTEGRATION retornam 503 com `Retry-After`, INTERNAL
  retorna 500 genérico. Request inválido e empresa inexistente mantêm 4xx normais.
- Nenhum dado é persistido pelo cálculo: não há invoice, evento, sequência DPS,
  outbox, snapshot/conciliação, crédito, webhook, BullMQ, S3 ou chamada à Sefin.
  Documento e nome do cliente não integram a resposta.
- **Desconto e paridade com a emissão:** o cálculo pré-emissão usa o desconto
  recebido no request. O mapper de persistência legado pode perder `discount`
  ao recarregar a nota para o worker; a paridade desta entrega foi verificada
  para entradas sem desconto. O problema precisa de correção separada antes
  de confiar em paridade de emissão com desconto. O fluxo de emissão não foi
  alterado nesta entrega.
- Simples que optar pelo regime regular em 2027, GOODS/MIXED e demais limitações acima continuam valendo.
- Perfis de serviço usam `service-tax-profiles`, nome real do contrato atual;
  o plano original citava `fiscal-services`. Não foi criada rota alternativa.

## 7. NF-e (modelo 55) e NFC-e (modelo 65)

Elas usam as mesmas rotas `/v1/invoices` (`type: "nfe"` ou `type: "nfce"`). Os roteiros estão em [`runbooks/nfe-homologacao.md`](runbooks/nfe-homologacao.md), [`runbooks/nfce-homologacao.md`](runbooks/nfce-homologacao.md) e [`runbooks/nfe-svc.md`](runbooks/nfe-svc.md).

| Tema | Situação |
| --- | --- |
| Ambiente | Só **teste (homologação)** para toda conta. A produção responde `422 NFE_PRODUCTION_DISABLED` até `NFE_PRODUCTION_ENABLED=true` (interruptor único, lido pela API, pelo worker e pelo site). Nenhuma nota emitida em teste tem valor fiscal. |
| Quem emite | Empresas do Simples Nacional e MEI (CRT 1 ou 4), com CSOSN, e empresas do Lucro Presumido ou Lucro Real (CRT 3, regime normal, só NF-e modelo 55). O CRT 2 fica fora, e a NFC-e do regime normal também (`NFCE_SCOPE_NOT_SUPPORTED`). |
| Regime normal (CRT 3) | O item leva CST do ICMS em vez de CSOSN: 00 e 20 (com `vBC`, `pICMS` e `vICMS`; o 20 com `pRedBC`), 40, 41 e 50 (só o CST), 51 (diferimento, só o CST, sem valores), 60 (ST retida antes, com os valores retidos opcionais) e 90 (valores só quando há alíquota). PIS e COFINS saem com CST 01 por padrão (`PISAliq`/`COFINSAliq`, base igual ao valor do item: mercadoria menos desconto mais frete, seguro e outras, sem excluir o ICMS), 04 a 09 sem valores e 49 a 99 em `PISOutr`/`COFINSOutr`. As alíquotas padrão (`pICMS`, `pPIS`, `pCOFINS`) e o CST padrão do ICMS ficam nos dados de NF-e da empresa; o RG Notas não supõe nenhuma, e a nota é recusada (`ICMS_RATE_REQUIRED`, `PIS_RATE_REQUIRED`, `COFINS_RATE_REQUIRED`) enquanto faltar a que o CST pede. Fora por enquanto: ICMS-ST próprio (CST 10, 30, 70), DIFAL, FCP, IPI, PIS/COFINS por quantidade (CST 03) e o crédito de ICMS. Confirme as alíquotas e os CST com o contador antes de emitir. |
| Parcelas (`cobr`) | A NF-e aceita `billing`: até 120 parcelas, numeradas 001, 002... pela data de vencimento, com a fatura (`nFat`, que fica o número da NF-e quando não é informado, `vOrig`, `vDesc`, `vLiq`). O RGNotas recusa vencimento antes de hoje e parcelas que somam mais que o `vNF`. As regras da SEFAZ para duplicatas (vencimento antes da emissão, numeração, soma igual ao líquido) foram lidas em fontes secundárias e não foram testadas na homologação. O `indPag` do pagamento não muda. |
| Frete (`transp`) | A NF-e aceita `transport`: `modFrete` (0 CIF, 1 FOB, 2 terceiros, 3 e 4 transporte próprio, 9 sem transporte, o padrão), a transportadora (CNPJ ou CPF com dígito, nome, IE, endereço, cidade, UF), o veículo (placa, UF, RNTC) e os volumes (quantidade, espécie, marca, numeração, pesos em kg). O valor do frete continua no item (`freight`, que forma o `vFrete`). Transportadora, veículo ou volumes com `modFrete` 9 são recusados (`NFE_TRANSPORT_WITHOUT_FREIGHT`); a NFC-e é sempre 9. Fora: ICMS retido do transporte (`retTransp`), reboque, vagão, balsa e lacres. As regras da SEFAZ para veículo em operação interestadual não foram conferidas na homologação. |
| Impostos | O RGNotas **não calcula** imposto de NF-e nem de NFC-e. Quem emite informa CFOP, NCM e CSOSN de cada item, como o contador orientou. |
| Estados | NF-e: todos, pela SEFAZ do estado ou pela SVRS. NFC-e: só os estados que têm endereço cadastrado no código, hoje **SP**; outro estado responde `422 UF_NOT_ENABLED`. |
| Pagamento integrado | O grupo `card` leva `tpIntegra`, `CNPJ` (operadora), `tBand`, `cAut`, `CNPJReceb` (quem recebe) e `idTermPag` (terminal), na ordem do leiaute PL_010i v1.02. O RGNotas não conversa com a maquininha: quem vende informa a autorização e o terminal (na Venda rápida, o terminal fica salvo no navegador do caixa). A obrigação de Goiás (pagamento integrado na NFC-e a partir de 01/02/2027 para faturamento até R$ 360 mil, IN 1.608/2025) foi lida em fontes secundárias: confira o texto oficial e o roteiro da SEFAZ-GO, inclusive o envio das informações das operadoras (ECONF), que fica de fora. |
| NFC-e | Sem CSC (usa o QR Code v3 online). A IE da empresa precisa estar credenciada na SEFAZ para emitir NFC-e. Não existe carta de correção. Contingência off-line existe (`tpEmis` 9). Cancelamento por substituição (110112, NT 2018.004) da NFC-e normal que uma off-line autorizada substituiu: até 168 horas, mesmo total e mesmo número de itens; não testado contra a SEFAZ. |
| IBS/CBS do Simples (NT 2026.005) | **Desligado por padrão.** Com o interruptor da empresa (`ibsCbsSimples`, só CRT 1, só homologação por enquanto: `NFE_IBS_CBS_SIMPLES_IN_PRODUCTION = false`), cada item leva `cAtivSN`, o grupo `IBSCBS` com CST 000, cClassTrib 000001 e `gTribSN` (alíquotas efetivas `pIBSSN`/`pCBSSN` informadas pelo contador; o valor é o do item, mercadoria menos desconto mais frete, seguro e outras, vezes a alíquota) e o `vItem` (VB01: esse mesmo valor do item); a nota leva `IBSCBSTot` (base, IBS e CBS zerados, `gTribSN` somando os itens) e `vNFTot` (W60: soma dos `vItem`, igual ao `vNF`). O MEI (CRT 4) nunca informa o grupo, e a NF-e de ajuste (`finNFe` 3) também não (UB12-05). **Sem `gIBSCBS` (NT 2025.002 v1.60):** a regra UB13-30, exceção 2, dispensa `gIBSCBS` para CRT 1 sem `tpRegimeIBSCBS`, como pede a NT 2026.005. Até a v1.60 a SEFAZ-GO recusava sem o grupo (rejeição 1022 em 02/12/2026); se isso voltar a acontecer, `NFE_SIMPLES_GIBSCBS=send` devolve o XML anterior: `gIBSCBS` com a base do item e as alíquotas da fase de teste (2026: IBS UF 0,1%, IBS municipal 0%, CBS 0,9%; regras UB18-10, UB37-10 e UB56-10, rejeição 1026 com zero) e `IBSCBSTot` somando base, IBS e CBS. Nesse modo, as alíquotas por ano ficam em `ibs-cbs-simples.group.ts`: 2026 fixa em `GIBSCBS_RATES_BY_YEAR`; em 2027 e 2028 o IBS é 0,05% + 0,05% (`GIBSCBS_IBS_RATES_BY_YEAR`) e a CBS vem de `NFE_GIBSCBS_PCBS_2027` (alíquota de referência do Senado menos 0,1 ponto, art. 346 da LC 214/25); sem ela, a nota de 2027 é recusada na montagem com `NfeIbsCbsRatesUnknownError`, e 2028 em diante também. O imposto do Simples em si é sempre o do `gTribSN`. `vItem` e `vNFTot` passam a ser obrigatórios com IBS/CBS em 29/03/2027 (homologação) e 26/04/2027 (produção) (VB01-05, W60-05). Leiaute validado com o schema PL_010i v1.02. Não cobrimos CRT 2, opção pelo regime regular (`tpRegimeIBSCBS`), devolução espelhada nem combustível monofásico. Nenhuma regra exige o grupo em produção para o Simples ainda (UB12-10 é "implementação futura"); o IBS/CBS do Simples vale a partir de 2027 (art. 348 da LC 214/25). |
| DANFE (NT 2026.010) | Segue o modelo retrato da NT 2026.010 (DANFE da reforma tributária, produção em 01/12/2026): CRT no quadro do emitente, campo "Tipo de Regime de Apuração do IBS e da CBS" reservado e vazio (a tag ainda não foi publicada), bloco "Total do IBS/CBS/IS" (valores que o XML não tem saem "-"; a linha monofásica só com `gMono`), linhas de FCP/DIFAL e ICMS monofásico só quando têm valor, e nos itens o cClassTrib e as bases, alíquotas e valores de ICMS, IBS UF, IBS municipal, CBS, IS e IPI (com `gRed`, a alíquota efetiva `pAliqEfet`). Fora por enquanto: o leiaute paisagem (alternativo na NT) e o QR Code no DANFE modelo 55, que a NT diz que virá em alteração específica. O DANFCE da NFC-e não tem mudança publicada para a reforma. |
| Valor líquido do produto e pagamento antecipado (NT 2026.008 v1.02) | **Não informado.** O RGNotas não manda `vProdLiq` (I11c) nem `vProdLiqTot` (W01a): a regra que os tornaria obrigatórios (I11c-10) é "implementação futura", e as demais (I11c-20, W01a-10, W01a-20) só valem quando o campo é informado. Quando a I11c-10 ganhar data de produção, cada item precisa de `vProdLiq` (= `vUnComLiq` × `qCom`, tolerância de 0,01) e a nota do total `vProdLiqTot`. O grupo `ICMSPrevistoPagtoAntecip` (NB) é proibido na NFC-e e, na NF-e, só cabe na nota de débito de pagamento antecipado (`tpNFDebito` 06) ou na compra governamental com fornecimento posterior (`tpOperGov` 4), que o RGNotas não emite. Split payment (NT 2026.006 v1.02): não montado, sem exigência em 2026. |
| Homologação | O spike contra a SEFAZ depende de um certificado A1 de uma empresa com Inscrição Estadual e deve ser rodado pelo dono do projeto: veja [`nfe-spike.md`](nfe-spike.md). Antes de ligar a produção, o roteiro de aceite dos runbooks precisa estar preenchido. |

## Calculadora do Simples Nacional: quando revisitar

A Receita publica uma calculadora própria do Simples Nacional (`calculadora-rtc-simples-nacional`, tag `1.0.2`).
Não integramos ainda: ela precisa da alíquota efetiva do Simples da empresa (`aliquotasEfetivas`, do PGDAS-D, ainda
indisponível), usa campos da NT 009 sem XSD publicado e vale a partir de 2027. Revisitar quando acontecer qualquer
um destes:

- saiu o endpoint assistido ou a release 16 do PGDAS-D;
- a NT 009 teve o XSD publicado;
- a data de obrigatoriedade para ME/EPP foi definida.

Veja [exemplos](examples.md), [observabilidade](observability.md) e o
[registro de homologação](homologation.md). A implementação e os testes de
cálculo não acrescentam homologação na Produção Restrita.

As datas fiscais que vêm aí estão em [`fiscal-dates.json`](fiscal-dates.json). O workflow `fiscal-dates` abre um issue 30 e 7 dias antes de cada uma (`scripts/check-fiscal-dates.sh`).
