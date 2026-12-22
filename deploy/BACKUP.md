# Automatic backup

`deploy/scripts/backup.sh` copies, every day, what an RGNotas install cannot lose:

| What | Why |
| --- | --- |
| The Postgres database (`pg_dump -Fc`) | Companies, customers, invoices, numbering, credits. |
| The deploy `.env` | It holds `SECRETS_ENCRYPTION_KEY` and `NFSE_MASTER_KEY`. Without them the A1 certificates and the secrets saved in the database cannot be read, so a database backup alone does not bring the install back. |
| The invoice files in the S3 bucket (PDF, XML) | Optional, on by default when there is an off-server destination. |

Everything is encrypted with GPG (AES-256) before it is written, with a passphrase that lives in a file outside the backup. The dump is checked with `pg_restore --list` before it is kept, so a broken dump never replaces older copies. Local copies older than `BACKUP_KEEP_DAYS` (14) are deleted, only inside `BACKUP_DIR` and only files named like the backup. The copy outside the server goes through [rclone](https://rclone.org), so the destination can be any rclone remote: an S3 bucket at another provider, Backblaze B2, Google Drive, another server over SFTP. The bucket files are copied, never synced, so a file deleted by mistake on the server stays at the destination.

## Setup on the server

Run as root, from the repository root (`/opt/rgnotas`).

1. Install the tools: `apt install gpg rclone` (or rclone's own installer for a newer version).
2. Create the passphrase file and **keep a copy of it outside the server** (a password manager). Without it no backup can be opened.

   ```bash
   install -m 600 /dev/null /root/.rgnotas-backup-pass
   openssl rand -base64 48 > /root/.rgnotas-backup-pass
   ```

3. Configure the destination with `rclone config` (for example a remote called `bkp` pointing to a bucket), then check it with `rclone lsd bkp:`.
4. Write `/etc/rgnotas-backup.env` (mode 600):

   ```bash
   BACKUP_PASSPHRASE_FILE=/root/.rgnotas-backup-pass
   BACKUP_REMOTE=bkp:rgnotas-backup
   # Only when the stack is not started with deploy/docker-compose.yml:
   # COMPOSE="docker compose --env-file /opt/rgnotas/deploy/.env -f /opt/rgnotas/docker-compose.vps.yml"
   # Optional: a URL pinged after each full success (healthchecks.io, Uptime Kuma push...)
   # BACKUP_HEALTHCHECK_URL=https://hc-ping.com/<uuid>
   ```

   Every setting and its default is listed at the top of `deploy/scripts/backup.sh`.
5. Run it once by hand and read the log: `deploy/scripts/backup.sh`.
6. Turn on the daily run (03:15, plus up to 10 minutes):

   ```bash
   cp deploy/systemd/rgnotas-backup.service deploy/systemd/rgnotas-backup.timer /etc/systemd/system/
   systemctl daemon-reload
   systemctl enable --now rgnotas-backup.timer
   systemctl list-timers rgnotas-backup.timer
   ```

After each full success the script also tells the panel (through Redis), so **Admin → Sistema** shows the date of the last backup and the outage alerts e-mail the admins when it is more than 36 hours old. Logs: `journalctl -u rgnotas-backup`. The time of the last full success is in `/var/backups/rgnotas/last-success`. A healthcheck URL is the simplest way to be told when a night is missed.

## Restoring

### Monthly restore test (no downtime)

`deploy/scripts/restore-test.sh` proves the newest local backup opens: it decrypts it, restores it into a scratch database (`rgnotas_restore_test`) inside the same Postgres container, counts the companies and the applied migrations, and drops the scratch database. The live database is never touched. It reads the same `/etc/rgnotas-backup.env`.

```bash
deploy/scripts/restore-test.sh
```

The last line reads `ok: N empresa(s), M migração(ões)`. Any other ending means that backup cannot be restored: fix it before you need it.

### Full restore

Test a full restore at least once, on another machine, before you need it.

```bash
# 1. Bring the files back (or take them from /var/backups/rgnotas)
rclone copy bkp:rgnotas-backup/banco/rgnotas-db-YYYYMMDD-HHMMSS.dump.gpg .
rclone copy bkp:rgnotas-backup/env/rgnotas-env-YYYYMMDD-HHMMSS.tar.gpg .

# 2. Decrypt
gpg --batch --pinentry-mode loopback --passphrase-file /root/.rgnotas-backup-pass \
  -o rgnotas.dump -d rgnotas-db-YYYYMMDD-HHMMSS.dump.gpg
gpg --batch --pinentry-mode loopback --passphrase-file /root/.rgnotas-backup-pass \
  -o rgnotas-env.tar -d rgnotas-env-YYYYMMDD-HHMMSS.tar.gpg

# 3. Put the .env back first (it has the keys), then start only Postgres
tar -C deploy -xf rgnotas-env.tar
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d postgres

# 4. Restore into the empty database
docker compose --env-file deploy/.env -f deploy/docker-compose.yml exec -T postgres \
  pg_restore -U rgnotas -d rgnotas_dev --clean --if-exists --no-owner < rgnotas.dump

# 5. Start everything else, then bring the invoice files back into the bucket if needed
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d
```

Delete the decrypted `rgnotas.dump` and `rgnotas-env.tar` when you are done.
