# Perguntas para o contador (antes de implementar)

Três melhorias dependem de uma decisão fiscal. Cada uma muda o XML enviado à SEFAZ ou à Sefin, então só entram depois destas respostas. Leve este arquivo à conversa e anote as respostas aqui mesmo.

## 1. Nota de crédito e nota de débito na NF-e (finalidades 5 e 6)

Hoje o RG Notas emite as finalidades 1 (normal), 2 (complementar) e 4 (devolução). A reforma (NT 2025.002) criou a 5 (nota de crédito) e a 6 (nota de débito), com o tipo da nota (`tpNFCredito` / `tpNFDebito`) e ajustes de IBS/CBS.

1. Quais clientes do escritório vão precisar delas em 2027? Regime normal, Simples, ou ambos?
2. Quais tipos de nota de débito e de crédito eles usam de fato (por exemplo: multa e juros, transferência de crédito, retorno de ajuste, desconto após a venda)?
3. A nota sai sempre referenciando uma NF-e emitida no RG Notas, ou também notas emitidas em outro sistema (chave digitada)?
4. Ela movimenta estoque e contas a receber, ou é só tributária?

## 9. Arquivo para o contador: SPED Fiscal (EFD ICMS/IPI) ou Sintegra

1. Os clientes de varejo em Goiás entregam EFD ICMS/IPI, Sintegra, ou nenhum dos dois (Simples dispensado)?
2. O escritório quer o arquivo pronto para transmitir, ou só um arquivo para conferir e importar no sistema do escritório?
3. Quais blocos importam (C100/C170 de entradas e saídas, H010 de inventário, 0200 de produtos)? Inventário anual (bloco H) entra?
4. As notas de compra vêm todas pelo XML importado no RG Notas, ou há compras sem XML?

## 10. Optante pendente do Simples na NFS-e (`opSimpNac` 4)

1. Quando uma empresa está "pendente" (pediu o Simples e ainda não teve o deferimento), como ela fica sabendo e por quanto tempo isso dura?
2. Nesse período a nota sai como optante pendente e depois precisa de algo (substituição, nada)?
3. O escritório tem clientes nessa situação hoje?

## Respostas

| Item | Resposta | Data |
| --- | --- | --- |
| 1 | | |
| 9 | | |
| 10 | | |
