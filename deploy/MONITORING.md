# Monitor externo (para saber quando a VPS inteira cai)

Os alertas de **Admin → Sistema** saem da própria VPS: se o servidor desligar, ficar sem rede ou sem disco, ninguém manda o e-mail. Um monitor de fora cobre esse caso. Qualquer serviço que faça uma requisição HTTP a cada poucos minutos serve; abaixo, dois jeitos sem custo.

## O que vigiar

| Monitor | Endereço | Esperado | Intervalo |
| --- | --- | --- | --- |
| API viva | `https://SEU-DOMINIO-DA-API/v1/health/live` | HTTP 200 | 1 a 5 min |
| API pronta (banco e Redis) | `https://SEU-DOMINIO-DA-API/v1/health/ready` | HTTP 200 | 5 min |
| Painel | `https://SEU-DOMINIO-DO-PAINEL/` | HTTP 200 | 5 min |
| Backup da noite | URL de "push" (abaixo) | um ping por dia | alerta após 26 h |
| Certificado HTTPS | o mesmo domínio | vence em mais de 14 dias | diário |

`/v1/health/live` só diz que o processo responde. `/v1/health/ready` também confere o Postgres e o Redis; prefira-o para o alerta principal se o seu monitor aceitar alguns segundos de resposta.

## Opção 1: um serviço pronto (mais simples)

Serviços como UptimeRobot, Better Stack ou Healthchecks.io têm plano gratuito:

1. Crie um monitor HTTP para cada endereço da tabela, com alerta por e-mail (e, se quiser, Telegram ou WhatsApp).
2. Para o backup, crie um monitor do tipo "heartbeat"/"cron" com período de 1 dia e tolerância de 2 horas, copie a URL de ping e coloque em `/etc/rgnotas-backup.env`:

   ```bash
   BACKUP_HEALTHCHECK_URL=https://hc-ping.com/<seu-uuid>
   ```

   O `deploy/scripts/backup.sh` chama essa URL só quando o backup termina inteiro. Se uma noite falhar, o serviço avisa.

## Opção 2: Uptime Kuma em outra máquina

O [Uptime Kuma](https://github.com/louislam/uptime-kuma) é um monitor que você hospeda. **Não o instale na mesma VPS do RG Notas**: se ela cair, o monitor cai junto. Use outra VPS pequena, um computador que fica ligado ou um Raspberry Pi.

```bash
docker run -d --restart=always -p 3001:3001 -v uptime-kuma:/app/data --name uptime-kuma louislam/uptime-kuma:1
```

Abra `http://IP-DA-MAQUINA:3001`, crie a conta e adicione:

- monitores **HTTP(s)** para os endereços da tabela;
- um monitor **Push** para o backup (intervalo 86400 s); a URL que ele mostra vai em `BACKUP_HEALTHCHECK_URL`;
- notificação por e-mail (SMTP) ou Telegram em **Configurações → Notificações**.

## Testar

1. Pare a API por um minuto (`docker compose ... stop api`) e confira se o alerta chega; depois `start api`.
2. Rode o backup à mão (`deploy/scripts/backup.sh`) e confira se o monitor de push registrou o ping.
