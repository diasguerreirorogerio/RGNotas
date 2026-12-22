# Docker deployment

This directory contains the Dockerfiles for the API, worker, and web application.

| File | Purpose |
| --- | --- |
| `docker-compose.yml` | Production stack with external S3 storage. |
| `docker-compose.local.yml` | Local override that adds LocalStack for testing. |
| `docker-compose.dokploy.yml` | Production stack for Dokploy: no Caddy and no published ports (Dokploy routes the domains). Keep it in sync with `docker-compose.yml`. |
| `.env.example` | Production configuration template. Sets `DEPLOYMENT_MODE=self_hosted` (billing off). |
| `.env.local.example` | Local configuration template. |
| `Caddyfile` | Optional HTTPS proxy for a VPS without its own hosting proxy (`--profile proxy` of `docker-compose.yml`). |
| `apache/rgnotas-https-redirect.conf` | Port 80 for a VPS where Apache holds it and another proxy serves HTTPS. See "HTTPS on every visit" below. |
| `scripts/backup.sh`, `systemd/rgnotas-backup.*` | Daily encrypted backup of the database, the `.env` and the invoice files, with a copy outside the server. See [BACKUP.md](BACKUP.md). |
| `Dockerfile.api`, `Dockerfile.web`, `Dockerfile.rtc` | Images for the API and worker (same image), the dashboard, and the tax calculator. |

From the repository root, run `node scripts/setup-env.mjs` to generate the env files. Follow [the self-hosting guide](../SELF_HOSTING.md) to start either environment.

## HTTPS on every visit

The web and the API send `Strict-Transport-Security` (one year), so a browser that opened the site once over HTTPS keeps using it. The first visit typed without `https://` still goes to port 80, and port 80 must answer with a redirect, never with a page. With the `proxy` profile, Caddy does that by itself. When another server holds port 80 (a VPS with Apache, for example), Caddy cannot, and `http://<domain>` shows that server's default page instead. Then:

1. As root, copy the file, put your domains in `ServerName` and `ServerAlias`, and turn it on. Other sites on the same Apache are not touched.

   ```sh
   cp deploy/apache/rgnotas-https-redirect.conf /etc/apache2/sites-available/
   mkdir -p /var/www/rgnotas-empty
   a2enmod rewrite
   a2ensite rgnotas-https-redirect
   apachectl configtest && systemctl reload apache2
   ```

2. Check every domain from any machine: `scripts/check-https.sh rgnotas.example.com api.rgnotas.example.com`. It only reads, and exits 1 when a domain answers over plain HTTP or sends no HSTS.

## Platform admin

`OPS_ALERT_EMAILS` (in `.env`, comma-separated) lists who is e-mailed when the servers cannot reach the government NFS-e portal. Every minute the worker opens a TLS connection to `sefin.nfse.gov.br`, `adn.nfse.gov.br`, `www.gov.br` and a control host outside the government (`PORTAL_PROBE_CONTROL_HOST`, default `1.1.1.1`); it only checks it can connect, with no certificate and no request. Three bad checks in a row open the alert, two good ones close it; each incident sends one "down" e-mail and one "recovered" e-mail. Real emissions that fail to connect (`OPS_ALERT_EMISSION_FAILURES` in 10 minutes, default 10, 0 = off) raise the same alert. The worker must be able to send e-mail (`RESEND_API_KEY`). Turn it all off with `PORTAL_PROBE_ENABLED=false`.

`TEST_QUEUE_CONCURRENCY` (in `.env`, default 2, 1 to 10) is how many test (homologação) jobs each `*-test` queue runs at once per worker. Test notes use their own queues, so a big test run never delays production. Nothing to migrate: jobs already in the old queues finish normally.

`PLATFORM_ADMIN_EMAILS` (in `.env`, comma-separated, lowercase, no spaces) lists who can open `/app/admin`. Empty or missing means nobody is admin. The e-mail must be verified, and only a cookie session counts (API keys and MCP never are admin). The list is read at startup: restart the API after changing it. In self-hosted mode the credit grant does not exist.

Admins must also turn on **two-step verification** (an authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password). An admin who has none is asked to scan the QR code at the next sign-in and gets 10 recovery codes, shown once. An older session without it gets `403 TWO_FACTOR_SETUP_REQUIRED` in the Admin until it is turned on in Settings. If an admin loses the phone and the codes, another admin removes it in **Admin → Usuários** (reason kept in the audit trail). As a last resort, `AUTH_ADMIN_TWO_FACTOR_REQUIRED=false` in `.env` (read at startup) lifts the requirement; turn it back on as soon as possible. Customers can turn it on in Settings; for them it is optional.

In cloud mode, **Admin → Cobrança** (`/app/admin/billing`) configures payments without editing `.env` or running commands:
- the Stripe secret key, tested with Stripe before it is saved;
- the Woovi App ID and webhook token;
- whether card and Pix payments are on;
- the name shown on the Stripe Checkout page.

Keys are stored encrypted with `SECRETS_ENCRYPTION_KEY` and never shown again; a value left empty falls back to `.env`. **Preparar Stripe** creates the plan prices, the customer portal and the webhook (at `PUBLIC_API_URL`/v1/webhooks/stripe) in the Stripe account and saves the webhook secret. It is safe to run again. For Pix, **Cadastrar webhooks** registers in the Woovi account one webhook per payment event (at `PUBLIC_API_URL`/v1/webhooks/woovi) with a new token saved encrypted; it is also safe to run again, and a new App ID is tested with Woovi before it is saved. Changes reach every API and worker process within 30 seconds, with no restart. **Modo da instalação** on the same page switches between cloud (plans, coupons and payments) and self-hosted (unlimited, no billing) without editing `.env`. The choice is saved in the database and wins over `DEPLOYMENT_MODE` of `.env` (which stays the default until the first change). The mode decides which parts of the API load, so the API and the worker restart by themselves within 30 seconds to apply it: Docker brings them back (`restart: unless-stopped`, already set in both compose files), and the page waits until the API answers in the new mode. Switching to cloud moves every existing account from the self-hosted plan to Free (grant plans in Admin → Usuários) and opens sign-up unless `AUTH_SIGNUP_MODE` says otherwise. Switching to self-hosted makes every account unlimited; subscriptions already in Stripe or Pix Automático keep charging there, so cancel them first. Before saving, the API checks that `.env` can start in the new mode and refuses with the missing keys otherwise; if a saved mode still cannot start (for example after an `.env` change), the API keeps the `.env` mode, does not restart in a loop, and the page lists what is missing. In cloud, Stripe is only required in `.env` when it is listed in `PAYMENT_ALLOWED_PROVIDERS`, or when that variable is unset and `STRIPE_SECRET_KEY` is set: a cloud install that charges only with the Pix key (or with keys saved on this page) starts without any `STRIPE_*` variable. In self-hosted mode the page stays visible, and keys saved there take effect once the mode is cloud.

**Pix na sua conta (chave Pix)** takes Pix on the admin's own key at any bank without a Pix API, Nubank included. Turn it on and fill in the key (CPF, CNPJ, e-mail, phone with +55 or random key), the receiver name and the city. Customers then see **Pix (QR fixo)** at checkout. They get a static BR Code with the exact amount and a short code (txid). The price drops by 1 to 99 cents, so that no two waiting payments share an amount. No provider says when the money arrives, so nothing is released by itself. The admin either confirms each payment in the list (**Confirmar** / **Recusar**), or uploads the bank statement as OFX or CSV. The page then shows which payments the statement settles (same amount within 30 days; the code in the entry text wins), and **Confirmar reconhecidos** confirms them. A statement entry can confirm only one payment. Entries in doubt are left for the admin. A plan paid this way can be paid again in its last 7 days (**Pagar renovação** on the customer's billing page), and the new month starts where the current one ends. Every confirmation and refusal goes to the admin history.

**Faturas de renovação** (Admin → Cobrança) e-mails each subscriber the invoice as a PDF attachment: before the due date (the days chosen there, default 7 and 1), on the due date, the day after and on the last day of the grace. Plans charged by themselves (card subscription, Pix Automático) get only the first notice. With Pix na sua conta switched on, the invoice already carries the renewal QR Code and copy-and-paste code, valid until the grace ends; the admin confirms it like any other static Pix. An annual plan paid by Pix or card can also be renewed in its last days, and paying early adds the new period after the current one. After a Pix payment of a plan the subscriber gets a receipt as a PDF; card payments keep Stripe's own receipt. The **tolerância** (grace, 0 to 30 days, default 7) is how long a paid plan keeps working after the due date; it applies to every method. The PDF shows the name saved in **Nome mostrado na página de pagamento** and no other brand (none when no name is saved). The invoices go to the workspace billing e-mail when it has one, otherwise to its admin and billing members. The worker sends them daily at 08:40 and 14:40 (São Paulo); each notice goes once. The billing page shows the next due date with **Baixar fatura (PDF)**.

**Inadimplência** (Admin → Inadimplência, `/app/admin/nonpayment`) lists the paid plans past due without a payment (up to 180 days) and the workspaces suspended for nonpayment, oldest bill first, with the days late, the renewal amount, the stage and the suspension date. **Dar mais dias** (1 to 60, with a reason) stops the notices and the automatic suspension until then and gives a workspace suspended for nonpayment its access back at once; the admin's own suspension is never touched. **Reenviar cobrança** sends the notice for the current stage again with the payment link, at most once an hour per workspace. Both go to the admin history. Not available in self-hosted mode.

**Planos** (Admin → Planos) edits the paid plans without a deploy: name, description, monthly price, price per month on the annual plan (the page shows the discount), notes per month, companies, daily limit, support, order and the "Mais popular" highlight. The site, the billing page and `GET /v1/plans` pick a change up within a minute. A new price applies to new purchases only. Current subscribers keep what they pay: Stripe keeps the old card price on existing subscriptions (the new one is created in Stripe when the plan is saved, or later with **Preparar Stripe**), Pix Automático keeps the amount of its contract, and manual renewals (Pix na sua conta, annual by Pix or card) charge the lower of the price the workspace bought and the new one. **Tirar de venda** takes a plan off the price list and the checkout; its subscribers keep it and can renew it. **Só por link** sells a plan only through `/app/billing?plan=<id>` (the page shows the link). **Novo plano** creates one; its id cannot change later. The free plan and the self-hosted plan are not listed, and the last plan on the price list cannot be taken off it. Every change goes to the admin history with the values before and after. The flags for webhooks, API keys and XML/PDF download are not editable: every plan includes them.

**Cupons** (Admin → Cupons) creates discount codes for the first payment of a plan: a percentage (1 to 90%) or a fixed amount, optionally only for some plans, only monthly or annual, with a limit of uses and an end date. The customer types the code in the checkout and sees the new total before paying. A coupon works on the annual plan (Pix or card) and on Pix na sua conta; automatic monthly charges (card subscription and Pix Automático) do not take coupons, because they charge the same amount every month. Each account uses a coupon once, and a charge never goes below R$ 1,00. A use counts when the payment is confirmed, so the list shows real uses. The code and the discount cannot change after creation: switch the coupon off and create another. When our coupon is used on the annual card payment, the Stripe page does not offer its own promotion codes. Every change goes to the admin history.

In cloud mode the admin can also give a workspace a paid plan at no charge (owner, partners): on the user page, **Dar plano sem cobrança** picks the plan, an optional end date and a reason (kept only in the admin history). While the grant lasts, Stripe neither charges for nor changes that plan, and the customer is not offered a checkout. A workspace that still pays a Stripe subscription must cancel it first. **Encerrar plano cedido** takes the workspace back to Free. After the end date the workspace keeps the plan name but has no plan invoices until it subscribes or gets another grant. In self-hosted mode this action does not exist either. A daily job e-mails the workspace owners 7 days and 1 day before a grant with an end date runs out, and sends the list to `OPS_ALERT_EMAILS`. The **Saúde da cobrança** card on Admin → Cobrança lists the grants ending within 7 days with **Prorrogar 30 dias** (counted from today when the grant already ended), when the last Stripe notice and the last confirmed Pix arrived, Pix charges that expired without a Woovi notice, and how many subscriptions are in arrears.

`AUTH_SIGNUP_MODE` (`closed`, `allowlist` or `open`; default `closed` when self-hosted) decides who can create a **new** account; `AUTH_SIGNUP_ALLOWLIST` lists the e-mails or `@domains` for `allowlist`. People who already have an account, e-mails in `PLATFORM_ADMIN_EMAILS` and e-mails with an open invitation always get in, so put your own e-mail in `PLATFORM_ADMIN_EMAILS` before the first login. Both are read at startup.

## Data cleanup

The worker runs a daily purge (04:00, São Paulo) of old data: finished outbox rows (14 days; failed ones 90; test ones 3), webhook deliveries RGNotas sent to your customers (the body is erased after 30 days; final failures are deleted after 90) the notices received from sales and payment platforms (body erased after 30 days; finished sales have the buyer data erased after 90) and the invoices of the test environment (NFS-e, NF-e and NFC-e already authorized, cancelled, rejected or failed, deleted with their PDF and XML files after `TEST_INVOICE_RETENTION_DAYS`, default 30; live invoices are never touched and numbers are never reused). It starts as a dry run: with `DATA_RETENTION_ENABLED=false` (the default) it only counts and logs what it would delete (log lines with `event=data_retention`, fields `rule`, `matched`, `deleted`). After a week of logs, set `DATA_RETENTION_ENABLED=true` on the worker to delete. Rules: `api/src/modules/invoice/infra/typeorm-outbox-retention.ts` and `api/src/infra/retention/notice-retention.ts` and `api/src/modules/invoice/infra/typeorm-test-invoice-retention.ts`.

New Redis jobs expire by themselves. Jobs created before that change stay forever; clean them once after updating (inside the running container, from the repository root). The first command is a dry run that only counts; the second deletes old finished jobs:

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml exec worker node scripts/queue-clean.mjs
docker compose --env-file deploy/.env -f deploy/docker-compose.yml exec worker node scripts/queue-clean.mjs --apply
```

## NF-e

NF-e and NFC-e are open to every workspace in test (homologação), with nothing to release. Production stays blocked (`422 NFE_PRODUCTION_DISABLED`) until `NFE_PRODUCTION_ENABLED=true`, the only switch. To go live set it to `true` on the api, the worker and the web: the web only uses it to swap the "test, production soon" notes on `/nf-e`, `/nfc-e` and the home FAQ for the production text (read at runtime, no rebuild; the pages refresh within a minute). `NFE_ENABLED` no longer exists: remove it from your environment. `NFE_TEST_PROVIDER` (`sefaz` or `fake`) and `NFE_SEFAZ_TIMEOUT_MS` are optional.

## Web build variables

Next.js inlines `NEXT_PUBLIC_*` values into the browser bundle at build time. Supply them as build variables or Docker build args (`docker build -f deploy/Dockerfile.web --build-arg NEXT_PUBLIC_META_PIXEL_ID=... .`), or through Compose `web.build.args`. Setting runtime environment variables does not update these values; rebuild the image after changing them.

The web Docker build logs `NEXT_PUBLIC_META_PIXEL_ID`, `NEXT_PUBLIC_GA_ID`, and `NEXT_PUBLIC_API_URL`. Both the Meta Pixel and Google Analytics are optional: an empty id means the script never loads, and the build never fails because of it.

## RTC calculator (Calculadora de Tributos)

The stack includes an internal `rtc-calculator` service (`Dockerfile.rtc`, Java 25). It is reachable only inside the Compose network, with no published ports. The image is built from the official open-source repository ([ReceitaFederal/calculadora-rtc-regime-regular](https://github.com/ReceitaFederal/calculadora-rtc-regime-regular), MIT license), so it does not depend on the government website. Nothing needs to be filled in: the version is pinned inside `Dockerfile.rtc` by two build arguments, `RTC_TAG` (the release tag) and `RTC_COMMIT` (its full commit). The build stops on purpose if the tag ever points to a different commit. The image keeps a copy of the project's license at `/app/LICENSE-calculadora-rtc.txt`.

The first build downloads Maven dependencies and creates the database from the repository's SQL files, so it takes a few minutes and needs about 3 GB of free disk. The pinned version (`app/db`, e.g. `1.7.3/V0074`) is also recorded in `rtc-pinned-version.txt`. To reproduce deploys exactly, publish the built image in your registry with the tag `rtc-<versaoApp>-<versaoDb>` and set `RTC_IMAGE` to it. After an update, run the smoke test: `RTC_URL=http://localhost:18080/api sh api/scripts/rtc-smoke.sh`.

The weekly `receita-versions` workflow (`.github/workflows/receita-versions.yml`) opens an issue when a tracked Receita repository publishes a newer version. To update the calculator, follow the [calculator update runbook](../docs/fiscal/runbooks/rtc-update.md).
