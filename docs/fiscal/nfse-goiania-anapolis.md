# NFS-e em Goiânia e Anápolis (GO)

Levantamento de 19/12/2026. O que vale em cada cidade, o que o RGNotas faz e o que ainda falta testar.

## Quem emite onde

| Quem | Goiânia (5208707) | Anápolis (5201108) | No RGNotas |
| --- | --- | --- | --- |
| MEI | Emissor Nacional (Sefin) | Emissor Nacional (Sefin) | Sefin, como já era |
| Simples Nacional (ME/EPP) | Emissor Nacional (Sefin), obrigatório desde 01/11/2026 | Emissor Nacional (Sefin), obrigatório desde 01/11/2026 | Sefin, como já era |
| Lucro Presumido e Lucro Real | Webservice da prefeitura (ISSNet, Nota Control), leiaute nacional v1.01 | Webservice da prefeitura (ISSNet, Nota Control), leiaute nacional | Webservice da prefeitura com `NFSE_ISSNET` ligado; Sefin com ele desligado (padrão) |

- A obrigação do Simples veio da Resolução CGSN nº 189/2026 (01/09/2026) e foi adiada para 01/11/2026 pela Resolução CGSN nº 191/2026. Anápolis confirma que emissores próprios podem ir direto pela API nacional, sem passar pelo webservice da cidade.
- Goiânia desligou o webservice ABRASF 2.04 em 03/08/2026; desde então só recebe o leiaute nacional. Anápolis adotou o padrão nacional pelo Decreto nº 52.525 (03/03/2026), com a emissão no sistema municipal.
- Na lista da Receita de 10/11/2026 (`web/lib/docs/data/nfse-municipios.json`), Goiânia aparece no Emissor Nacional desde 31/12/2025 e Anápolis só compartilhando notas com o ambiente nacional desde 04/09/2025.

## Como o RGNotas envia para a prefeitura

- `api/src/infra/external/nfse/issnet/`: a DPS é a mesma que vai à Sefin (montada pelo `DpsBuilder`), serializada no leiaute v1.01, assinada em `infDPS` com RSA-SHA1/SHA-1 (C14N inclusivo), como pede o manual da Nota Control, e enviada por `GerarNfse` (síncrono, uma DPS por chamada).
- SOAP 1.1 (`text/xml`), namespace `http://www.sped.fazenda.gov.br/nfse`, parâmetros `nfseCabecMsg` (cabeçalho `versao="1.01"`) e `nfseDadosMsg`, os dois como texto escapado (o WSDL declara `xsd:string`). TLS com o certificado A1 da empresa.
- Endereços: homologação `https://nfse.issnetonline.com.br/wsnfsenacional/homologacao/nfse.asmx` (a mesma para as duas cidades); produção `.../wsnfsenacional/goiania/nfse.asmx` e `.../wsnfsenacional/anapolis/nfse.asmx`. `NFSE_ISSNET_URLS` corrige um endereço sem nova versão.
- Recusa da prefeitura: antes de recusar a nota, o RGNotas consulta a DPS (`ConsultarNfseDps`, número e série, CNPJ e inscrição municipal). Se a DPS já gerou uma NFS-e (um reenvio depois de um tempo esgotado), essa nota é usada e conferida como as da Sefin.
- Sem resposta, tempo esgotado ou `E999` ("serviço temporariamente indisponível"): a nota fica em conferência e é tentada de novo, sem marcar recusa.
- Cancelamento: evento 101101 (`pedRegEvento`) assinado em `infPedReg` e enviado por `CancelarNfse`. A rota é decidida pela chave da nota: chave de Goiânia ou Anápolis com o 8º dígito 1 (gerada pelo sistema da cidade) vai à prefeitura; o resto vai à Sefin.
- `NFSE_ISSNET`: `off` (padrão) não muda nada; `test` manda só as notas de teste, para a homologação da cidade; `on` manda teste e produção. `NFSE_SEFIN_ENVIRONMENT=restricted` também segura as notas de produção na homologação da cidade.

## O que não foi testado

Nada foi enviado à prefeitura: este ambiente não alcança os servidores da ISSNet, e falta um certificado A1 de uma empresa do regime normal de uma das duas cidades. Pontos que dependem desse teste:

1. **SOAPAction**: usamos `http://www.sped.fazenda.gov.br/nfse/<Operação>`, o padrão de um serviço `.asmx` com esse namespace. Se a prefeitura responder "Server did not recognize the value of HTTP Header SOAPAction", é este valor.
2. **Formato da resposta**: o manual completo não estava acessível. O RGNotas procura o elemento `NFSe` e as `MensagemRetorno` (Codigo, Mensagem, Correcao) em qualquer lugar da resposta de `GerarNfse`, `ConsultarNfseDps` e `CancelarNfse`.
3. **Consulta "não encontrada"**: só uma mensagem com "não encontrada", "inexistente" ou "não localizada" prova que a DPS não foi usada; qualquer outra mensagem deixa a nota em revisão.
4. **Id do pedido de cancelamento**: segue a regra nacional atual (`PRE` + chave + tipo, 59 caracteres, sem `nPedRegEvento`). O esquema v1.01 da Nota Control pode esperar o formato antigo, de 62.
5. **Endereço de produção de Anápolis**: segue o padrão do de Goiânia, que foi informado por desenvolvedores no fórum do Projeto ACBr; a prefeitura não publicou o endereço.
6. **Assinatura SHA-1**: o manual pede SHA-1; a Sefin usa SHA-256.

## O que fica com a empresa e com quem opera o RGNotas

- Pedir à prefeitura a liberação do webservice em produção (Anápolis: notaeletronica@anapolis.go.gov.br; suporte técnico da Nota Control: suporte.anapolis@notacontrol.com.br) e, onde a cidade pede, a liberação da faixa de DPS em "Solicitação de Documentos Fiscais" no portal.
- Ter a inscrição municipal no cadastro da empresa: ela vai na DPS e na consulta.
- Emitir uma nota de teste com `NFSE_ISSNET=test` e conferir: autorização, consulta, cancelamento. Só depois ligar `NFSE_ISSNET=on`.

## Fontes

- Prefeitura de Anápolis, [início da implantação do padrão nacional](https://www.anapolis.go.gov.br/anapolis-inicia-implantacao-do-modelo-de-nota-fiscal-de-servico-eletronica-nfs-e-no-padrao-nacional/) (29/12/2025), [Simples Nacional no ambiente nacional](https://www.anapolis.go.gov.br/prefeitura-de-anapolis-alerta-optantes-pelo-simples-nacional-sobre-novas-regras-para-emissao-da-nota-fiscal-de-servicos-eletronica/) (23/06/2026), [mudança para 01/11/2026](https://www.anapolis.go.gov.br/prefeitura-de-anapolis-alerta-empresas-do-simples-nacional-sobre-mudanca-na-emissao-de-notas-fiscais/) (02/09/2026) e [Decreto nº 52.525](https://www.anapolis.go.gov.br/anapolis-adota-nfs-e-padrao-nacional-medida-visa-simplificar-cotidiano-das-empresas/) (09/03/2026).
- Prefeitura de Goiânia, [guia rápido do SGISS](https://www.goiania.go.gov.br/wp-content/uploads/2026/03/FAQ_FINAL_V3.pdf) (2026).
- Portal da NFS-e, [Simples Nacional e o Emissor Nacional](https://www.gov.br/nfse/pt-br/noticias/nfs-e-e-simples-nacional-obrigatoriedade-de-emissao-atraves-do-emissor-nacional) (28/04/2026).
- Manual de Integração NFS-e Padrão Nacional v1.01 da Nota Control (cópia publicada pela prefeitura de Duque de Caxias), lido em parte: SOAP document/literal, namespace, nomes das mensagens, algoritmos da assinatura, formatos dos Ids.
- Fórum do Projeto ACBr (fonte secundária): [desligamento do ABRASF 2.04 em Goiânia](https://www.projetoacbr.com.br/forum/topic/93905-comunicado-desativa%C3%A7%C3%A3o-ws-abrasf-204-goi%C3%A2nia/), [URL de produção ISSNet](https://www.projetoacbr.com.br/forum/topic/92979-url-de-produ%C3%A7%C3%A3o-issnet), [Nota Control Padrão Nacional](https://www.projetoacbr.com.br/forum/topic/87343-nota-control-issnet-bras%C3%ADliadf-padr%C3%A3o-nacional-rtc/).
- Focus NFe, [Anápolis (GO)](https://focusnfe.com.br/guides/nfse/municipios-integrados/anapolis-go/) (fonte secundária): provedor ISSNet, leiaute nacional, liberação do webservice em produção pela prefeitura.
