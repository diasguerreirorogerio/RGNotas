# Cupom da NFC-e na impressora térmica

A Venda rápida imprime o DANFCE de 80 mm sem abrir o PDF em outra aba: o arquivo vai para um quadro
escondido da própria página e o navegador manda imprimir. Em "Imprimir o cupom assim que a SEFAZ
autorizar (neste computador)", cada venda autorizada sai sozinha, uma vez; a escolha fica guardada só
naquele navegador.

## Sem a janela de impressão

Por padrão o navegador ainda mostra a janela de impressão, para escolher a impressora. No computador
do caixa dá para pular essa janela:

1. Instale a impressora térmica de 80 mm no sistema e deixe-a como **impressora padrão**, com papel
   de 80 mm e margens mínimas.
2. Abra o Google Chrome (ou o Edge) com a opção `--kiosk-printing`, por exemplo num atalho:
   - Windows: `"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing https://SEU-DOMINIO/app/pos`
   - Linux: `google-chrome --kiosk-printing https://SEU-DOMINIO/app/pos`
3. Feche todas as janelas do Chrome antes de abrir pelo atalho: a opção só vale quando o Chrome começa
   com ela.

Com isso, "Imprimir cupom" (e a impressão automática) vai direto para a impressora padrão.

## Limites

- Safari no iPhone e no iPad não imprime de um quadro escondido: lá o cupom abre numa aba nova, como
  antes.
- A impressão é a do próprio navegador (PDF). Comandos ESC/POS direto na impressora (por USB ou rede,
  para guilhotina e gaveta) não fazem parte desta versão.
