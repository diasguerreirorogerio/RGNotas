# Schemas XSD da NF-e

Pacote vigente: **PL_010i v1.02** (NT 2025.002 v1.60 e NT 2026.011 v1.00), publicado em 07/12/2026
no Portal Nacional da NF-e e em produção desde 14/12/2026. Leiaute 4.00.

## Origem

- Lista oficial: https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=
  (seção "Esquemas XML", linha "Pacote de Liberação nº 010i v.1.02").
- Arquivo oficial baixado em 2026-12-16: `PL_010i_v1.02.zip`, SHA-256
  `47816c411efac8b585e98d2f7526e9ccf30c96aa4824599f3684270adaf5f25b`.

O pacote da 010i também é de **diferenças**. Dele vieram `leiauteNFe_v4.00.xsd`,
`DFeTiposBasicos_v1.00.xsd` (os dois só ganharam campos opcionais da v1.60, como `gRedBC` e
`indTransicao408`) e `tiposBasico_v1.03.xsd` (só tipos novos dos
eventos da RTC). `nfe_v4.00.xsd`, `tiposBasico_v4.00.xsd` e `xmldsig-core-schema_v1.01.xsd` são
idênticos aos da 010h. Os demais arquivos (envio, consultas, eventos, inutilização, retornos)
continuam os da 010h, que vieram do espelho `nfephp-org/sped-nfe` (pasta `schemes/PL_010h`) e
foram conferidos contra o pacote oficial da 010h (SHA-256
`bcbf6b277f79a6983d69016dfe0430f09b8a191997a4706a24938acddc18dc81`). Todos com quebra de linha LF.

Ficam só os 26 arquivos alcançados a partir dos XSDs raiz usados pela Fase 1 (`nfe`,
`enviNFe`, `consStatServ`, `consSitNFe`, `envEvento`, `envCCe`, `inutNFe` e os retornos).

## Atualizar

1. Ver na lista oficial se saiu um pacote novo.
2. Baixar o ZIP, conferir o SHA-256 e trocar os arquivos (mantendo LF).
3. Atualizar `SCHEMA_PACKAGE` em `schema-validator.ts`, a pasta e este arquivo.
4. Rodar `yarn jest src/infra/external/nfe/sefaz/schema-validator.spec.ts`.

## Algoritmos da assinatura

`xmldsig-core-schema_v1.01.xsd` fixa C14N inclusivo (`REC-xml-c14n-20010315`), `rsa-sha1` e `sha1`
(atributos `fixed`). Por isso o assinador usa SHA-1: é exigência do leiaute, não escolha nossa.
