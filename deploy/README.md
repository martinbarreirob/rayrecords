# Deployment

Server: Hetzner CX23 (4 GB). Three small containers of our own (`web`, `api`, `cloudflared`). MongoDB is the instance that already runs on the server, with a separate database and a user that can only touch it.

```
Browser ──HTTPS──► Cloudflare ──tunnel──► cloudflared ──► web (nginx) ──► api:3000 ──► Mongo (database "rayrecords")
```

The tunnel is an outbound connection from the server to Cloudflare, so no inbound port is opened. The public hostname is configured in the Cloudflare dashboard.

## Memory budget

| Service        | `mem_limit` | Notes                                                                          |
| -------------- | ----------- | ------------------------------------------------------------------------------ |
| `web` (nginx)  | 64 MB       | Static files and a proxy.                                                      |
| `api` (Node)   | 256 MB      | `--max-old-space-size=192`: the GC runs before the kernel kills the container. |
| `cloudflared`  | 64 MB       | Tunnel connector.                                                              |
| Existing Mongo | -           | Shared with the other project; see below.                                      |

`memswap_limit` equals `mem_limit` everywhere: without swap, a runaway container cannot drag the rest down.

## First install

1. **Limited Mongo user.** From `mongosh` as an admin user:

   ```js
   use rayrecords
   db.createUser({ user: 'rayrecords', pwd: '<long password>', roles: [{ role: 'readWrite', db: 'rayrecords' }] })
   ```

2. **WiredTiger cache.** `compose.dev.yml` starts the local Mongo with `--wiredTigerCacheSizeGB 0.5`. If the server's Mongo is shared, that setting also affects the other project: only apply it there if that project tolerates it.

3. **Configuration.** Copy `deploy/.env.example` to `deploy/.env` and fill it in. If Mongo lives in another compose project, keep the `COMPOSE_FILE` override (`docker-compose.mongo-network.yml`) and set `MONGO_NETWORK` to that project's network (`docker network ls`).

   **Emails** (appointments only). With `MAIL_DRIVER=resend`, fill in `RESEND_API_KEY`, `MAIL_FROM` (`RayRecords <no-reply@send.example.com>`, on a domain verified in Resend) and `PUBLIC_URL` (`https://…`, for the links in the emails). Without them nothing is sent.

4. **Tunnel.** Create a Cloudflare Tunnel (Zero Trust > Networks > Tunnels, remotely managed), add a public hostname that points to `http://web:80`, and put the tunnel token in `TUNNEL_TOKEN`. The DNS record is a proxied CNAME to `<tunnel-id>.cfargotunnel.com`.

5. **Image access.** The repository is private, so its GHCR packages are too. The CI deploy job logs in to `ghcr.io` on the server with a short-lived token on every deploy. For a manual pull, run `docker login ghcr.io` with a GitHub token that has `read:packages`.

6. **Start.**

   ```bash
   cd deploy
   docker compose pull
   docker compose up -d
   ```

7. **User.** The app has a single user and no sign-up screen. Create it (or change its password) from the container. The password is asked for without echo, 12 characters minimum:

   ```bash
   docker compose exec -it api node dist/cli/create-user.js <username>
   ```

HTTPS is terminated by Cloudflare. nginx forwards `X-Forwarded-Proto`, which the API needs to set `Secure` cookies, and overwrites `X-Forwarded-For` with the real client address (from `CF-Connecting-IP`). The API only believes that header from peers on loopback or private networks (`TRUST_PROXY`, see [DEVELOPMENT.md](../docs/DEVELOPMENT.md#api-environment-variables)), which is where nginx is; keep the API port unpublished.

## Updating

On every push to `main`, CI runs the checks, publishes `rayrecords-api` and `rayrecords-web` to GHCR and deploys them over SSH. See [DEVELOPMENT.md](../docs/DEVELOPMENT.md#ci). To deploy by hand, from the repository root:

```bash
docker build -f apps/api/Dockerfile -t ghcr.io/martinbarreirob/rayrecords-api:latest .
docker build -f apps/web/Dockerfile --build-arg PRIMEUI_LICENSE=<key> -t ghcr.io/martinbarreirob/rayrecords-web:latest .
docker push ghcr.io/martinbarreirob/rayrecords-api:latest
docker push ghcr.io/martinbarreirob/rayrecords-web:latest
```

Then on the server:

```bash
cd deploy && docker compose pull && docker compose up -d
```

To roll back, set `TAG=<sha>` in `deploy/.env` (every build is also published under its commit SHA).

## Backups

`backup.sh` runs on the server every day at 03:15 UTC (cron of the user `deploy`). It dumps the whole `rayrecords` database, which holds everything the app stores: every account, logos included. Then it restores the dump in a throwaway MongoDB with no network and counts the documents of every collection. A copy only gets its final name when they match. Last, it sends to Cloudflare R2 every copy that is not there yet, downloads it again and compares it.

| What          | Where                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| Script        | `~/rayrecords/backup.sh`; CI does not upload it, so copy it again after a change                                   |
| Copies        | `~/backups/rayrecords/rayrecords-<date>.archive.gz`, with their `.sha256`                                          |
| Kept          | Every one for 365 days (`KEEP_DAYS`), and the first of each month for ever                                         |
| Log           | `~/backups/rayrecords/backup.log`                                                                                  |
| When it fails | `LAST_ERROR` appears beside the copies until one works. No older copy is deleted on that day                       |
| `.unverified` | A dump that did not pass the check, left there to be looked at                                                     |
| `.sent`       | The copy of that name is in R2                                                                                     |
| Keys of R2    | `~/rayrecords/backup.env`, readable by `deploy` only. Without it the copies stay on the server and the log says so |

To install it, or after changing it:

```bash
scp deploy/backup.sh nonchoperdas:rayrecords/backup.sh
ssh nonchoperdas 'chmod 700 ~/rayrecords/backup.sh && ~/rayrecords/backup.sh'
crontab -e   # on the server: 15 3 * * * $HOME/rayrecords/backup.sh >> $HOME/backups/rayrecords/backup.log 2>&1
```

**Cloudflare R2.** Nothing is ever deleted there: a year of copies takes about 60 MB. To set it up:

1. Create a private bucket with the jurisdiction of the European Union, since the copies hold data of clients.
2. In its settings, add a **bucket lock rule** for every object. While it lasts nobody can delete or overwrite a copy, not even with the keys of the server.
3. Create an API token with **Object Read & Write** on that bucket only.
4. Fill in `~/rayrecords/backup.env` on the server and run `~/rayrecords/backup.sh`:

   ```bash
   R2_ENDPOINT=https://<account id>.eu.r2.cloudflarestorage.com
   R2_BUCKET=<bucket>
   R2_ACCESS_KEY_ID=<access key id>
   R2_SECRET_ACCESS_KEY=<secret access key>
   ```

If the server is lost, download the copy from the Cloudflare dashboard and restore it as below in the new one.

**Restoring** replaces the database with the copy: what was saved after it is lost, so make a copy of the present state first. On the server:

```bash
~/rayrecords/backup.sh
cd ~/rayrecords/deploy && docker compose stop api
export URI="$(docker inspect rayrecords-api-1 --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^MONGO_URI=//p')"
printf 'uri: "%s"\n' "$URI" > ~/restore.yml && chmod 600 ~/restore.yml
docker cp ~/restore.yml nonchoperdas-mongodb-1:/tmp/restore.yml
docker exec -i nonchoperdas-mongodb-1 mongorestore --config=/tmp/restore.yml --nsInclude 'rayrecords.*' --drop --archive --gzip < ~/backups/rayrecords/rayrecords-<date>.archive.gz
docker exec nonchoperdas-mongodb-1 rm /tmp/restore.yml; rm ~/restore.yml
docker compose start api
```

`deploy/.env` is not in the copies: keep its values somewhere else too.

## Local development

```bash
pnpm dev:db     # Mongo in Docker (same limits as production)
pnpm seed       # sample data in the rayrecords_dev database
pnpm --filter @rayrecords/api create-user <username>   # once: the single user
pnpm dev:api    # API on :3000
pnpm dev:web    # Angular on :4300, proxying /api to the API
```

The seeder refuses to run when `NODE_ENV=production` or when the database name does not end in `_dev` or `_demo`, so it can never wipe the real database.
