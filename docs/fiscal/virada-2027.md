# Virada fiscal de dezembro de 2026 e janeiro de 2027: o que falta

Revisão de 22/12/2026, feita contra o código da `main`. Junta os lembretes abertos (#45, #46, #47, #48 e #117) numa lista só, separando o que é código do que é decisão do contador ou configuração da VPS.

| Data | O que muda | Situação no código | O que falta e quem faz |
|---|---|---|---|
| 24/12/2026 | NT 009 release 4: grupos do Simples Nacional na DPS (`opSimpNac` = 4, `regApIBSCBSSN`, `cAtvSN`, `gTribSN`, `vReceitaBrutaSN`) | Não montados. O XSD da release 4 não foi publicado no portal da NFS-e nem no fork `open-nfse` até 22/12/2026 (o mais novo é o da Produção Restrita de 24/11/2026). A produção segue no layout `rtc-v1.01` (`FISCAL_DPS_LAYOUT`), que não tem esses campos | Código: montar os grupos quando o XSD sair (esforço L, ver `nt-009-prontidao.md`, item 7). Até lá nada quebra: o layout em produção é o antigo e a NT não diz que os campos são obrigatórios em 2026 |
| 31/12/2026 | Fim da tolerância da Sefin para IBS/CBS (`sefinToleranceUntil`) e da fase de teste `ibscbs.test-phase` | Já codificado: a regra termina em 31/12/2026 (`policies/rules/index.ts`) | VPS: revisar `FISCAL_IBSCBS_UNAVAILABLE_MODE` (padrão `block`). Manter `block` |
| 01/01/2027 | Regime regular: a Calculadora RTC ainda não tem alíquotas de 2027 | A 1.7.3 (V0074) só mexe em vigência de dezembro; não traz alíquotas de 2027. Sem elas, o regime regular recebe `TAX_RATE_NOT_FOUND` | Acompanhar a próxima versão da calculadora (o workflow `receita-versions` abre issue sozinho) |
| 01/01/2027 | IBS/CBS do Simples na NF-e e NFC-e (NT 2026.005) e regra `simples.ibscbs-effective` | `cAtivSN`, `gTribSN` e `IBSCBSTot` prontos; por padrão o `gIBSCBS` do Simples é omitido (`NFE_SIMPLES_GIBSCBS=omit`, NT 2025.002 v1.61). Produção fiscal de NF-e/NFC-e continua desligada | Contador: confirmar se MEI e Simples destacam IBS/CBS em 2027 e a CBS de 2027 (`NFE_GIBSCBS_PCBS_2027`). Só depois ligar `NFE_IBS_CBS_SIMPLES_IN_PRODUCTION` |
| 01/03/2027 | NT 2026.008: `vProdLiq` obrigatório | Feito no PR #164 | Nada |

## Ensaio da virada (28/12/2026)

Testes automáticos em `api/src/modules/invoice/application/fiscal/fiscal-engine.wiring.spec.ts` (bloco "turn of the year") rodam o motor fiscal da NFS-e com competência em janeiro de 2027:

| Regime | Resultado em 04/01/2027 |
|---|---|
| MEI | Emite normalmente: IBS/CBS não se aplica |
| Simples Nacional | Emite normalmente: a calculadora não é chamada (IBS/CBS vai no DAS) |
| Lucro Presumido/Real, calculadora sem alíquotas de 2027 | Bloqueada com `TAX_RATE_NOT_FOUND`, em `block` ou `warn` |
| Lucro Presumido/Real, sem calculadora configurada, modo `warn` | Emite até 31/12/2026; bloqueada com `TAX_CALCULATION_UNAVAILABLE` a partir de 01/01/2027 |

Conclusão: a partir de 01/01/2027, as notas do regime regular ficam paradas até a calculadora trazer as alíquotas de 2027. Não existe saída automática no código, de propósito: emitir sem IBS/CBS depois do fim da tolerância seria uma nota rejeitada ou irregular. Se a calculadora atrasar, a decisão (esperar ou outro caminho) é do contador.

## Lembretes já vencidos

- **#43 (07/12, NT 009 releases 1 a 3):** decisão mantida de ficar em `rtc-v1.01` até testar o `nt009-r1` na Produção Restrita. O teste de ponta a ponta continua pendente (`nt-009-prontidao.md`, seção 7).
- **#44 e #70 (14/12, campos do Simples e split payment na NF-e):** nada a fazer nessa data; nenhuma regra torna os campos obrigatórios em 2026.
