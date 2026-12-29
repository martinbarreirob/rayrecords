#!/usr/bin/env bash
#
# Daily backup of the RayRecords database, run by cron on the server (see README.md, «Backups»).
#
# Dumps the whole database, restores the dump in a throwaway MongoDB with no network and counts the
# documents of every collection there. Only a copy that passes is given its final name, and old
# copies are deleted only after one that passes.
#
# With R2_* in backup.env, every copy also goes to Cloudflare R2, where nothing is ever deleted.
set -Eeuo pipefail
umask 077
export LC_ALL=C

DIR="${BACKUP_DIR:-$HOME/backups/rayrecords}"
API="${API_CONTAINER:-rayrecords-api-1}"
MONGO="${MONGO_CONTAINER:-nonchoperdas-mongodb-1}"
DB="${MONGO_DB:-rayrecords}"
# Every copy is kept this many days; the first one of each month, for ever.
KEEP_DAYS="${KEEP_DAYS:-365}"
MIN_FREE_MB=1024
CHECK="rayrecords-backup-check"
# Where the copies go outside the server: R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID and
# R2_SECRET_ACCESS_KEY.
ENV_FILE="${BACKUP_ENV:-$HOME/rayrecords/backup.env}"

log() { echo "$(date -u +%FT%TZ) $*"; }

mkdir -p "$DIR"
exec 9> "$DIR/.lock"
flock -n 9 || { log "ERROR another backup is running"; exit 1; }

WORK="$(mktemp -d)"
doing="making the copy"
finish() {
  local code=$?
  docker rm -fv "$CHECK" > /dev/null 2>&1 || true
  rm -rf "$WORK"
  if [ "$code" -ne 0 ]; then
    log "ERROR failed while $doing (code $code); no earlier copy was touched"
    log "failed while $doing" > "$DIR/LAST_ERROR"
  fi
}
trap finish EXIT

free_mb="$(df -Pm "$DIR" | awk 'NR == 2 { print $4 }')"
[ "$free_mb" -ge "$MIN_FREE_MB" ] || { log "ERROR only $free_mb MB free"; exit 1; }

name="rayrecords-$(date -u +%Y%m%d-%H%M%S)"
part="$DIR/$name.unverified.gz"
file="$DIR/$name.archive.gz"

# The address comes from the API container, running or not, and goes in by stdin: never in a command
# line, where any process could read the password.
uri="$(docker inspect "$API" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^MONGO_URI=//p')"
[ -n "$uri" ] || { log "ERROR no MONGO_URI in $API"; exit 1; }
if ! printf 'uri: "%s"\n' "$uri" |
  docker exec -i "$MONGO" mongodump --config=/dev/stdin --db "$DB" --archive --gzip \
    > "$part" 2> "$WORK/dump.log"; then
  tail -5 "$WORK/dump.log"
  exit 1
fi

# What the dump says it holds: «done dumping rayrecords.tickets (12 documents)»,
# with the name between backquotes in some versions.
tr -d '`' < "$WORK/dump.log" |
  sed -nE "s/.*done dumping $DB\.([^ ]+) +\(([0-9]+) documents?\).*/\1 \2/p" | sort > "$WORK/dumped"
[ -s "$WORK/dumped" ] || { log "ERROR the dump is empty"; exit 1; }

# The test restore, with the same image as the real one.
image="$(docker inspect "$MONGO" --format '{{.Config.Image}}')"
docker rm -fv "$CHECK" > /dev/null 2>&1 || true
docker run -d --rm --name "$CHECK" --network none --memory 768m --tmpfs /data/db:size=512m \
  "$image" mongod --wiredTigerCacheSizeGB 0.25 --bind_ip 127.0.0.1 > /dev/null
ready=
for _ in $(seq 60); do
  if docker exec "$CHECK" mongosh --quiet --eval 'db.runCommand({ ping: 1 }).ok' > /dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
[ -n "$ready" ] || { log "ERROR the test MongoDB did not start"; exit 1; }
if ! docker exec -i "$CHECK" mongorestore --archive --gzip --stopOnError \
  < "$part" > "$WORK/restore.log" 2>&1; then
  tail -5 "$WORK/restore.log"
  exit 1
fi
docker exec "$CHECK" mongosh --quiet "$DB" --eval '
  db.getCollectionNames()
    .filter((name) => !name.startsWith("system."))
    .forEach((name) => print(name + " " + db.getCollection(name).countDocuments({})))
' | sort > "$WORK/restored"
if ! diff "$WORK/dumped" "$WORK/restored"; then
  log "ERROR the restored copy does not match the dump"
  exit 1
fi

mv "$part" "$file"
(cd "$DIR" && sha256sum "$name.archive.gz" > "$name.sha256")
log "OK $name.archive.gz $(stat -c %s "$file") bytes," \
  "$(wc -l < "$WORK/dumped") collections, $(awk '{ n += $2 } END { print n }' "$WORK/dumped") documents"

doing="sending the copies to R2"
R2_ENDPOINT= R2_BUCKET= R2_ACCESS_KEY_ID= R2_SECRET_ACCESS_KEY=
if [ -f "$ENV_FILE" ]; then
  # shellcheck source=/dev/null
  . "$ENV_FILE"
fi

# curl signed for R2. The keys go in by stdin, never in a command line.
r2() {
  printf 'user = "%s:%s"\n' "$R2_ACCESS_KEY_ID" "$R2_SECRET_ACCESS_KEY" |
    curl --config - --aws-sigv4 "aws:amz:auto:s3" --silent --show-error --fail \
      --connect-timeout 20 --max-time 300 --retry 3 "$@"
}

# Whether R2 holds this very copy: it is downloaded and compared.
in_r2() {
  r2 --output "$WORK/back" "$1" 2> "$WORK/r2.log" && cmp -s "$WORK/back" "$2"
}

if [ -z "$R2_ENDPOINT$R2_BUCKET$R2_ACCESS_KEY_ID$R2_SECRET_ACCESS_KEY" ]; then
  log "WARNING R2 is not set up: the copies are only on this server"
  r2_on=
else
  for key in R2_ENDPOINT R2_BUCKET R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY; do
    [ -n "${!key}" ] || { log "ERROR $key is empty in $ENV_FILE"; exit 1; }
  done
  r2_on=1
  # Every copy without its `.sent` mark, so a day when R2 did not answer is made up for later.
  for copy in "$DIR"/rayrecords-[0-9]*.archive.gz; do
    stamp="$(basename "$copy" .archive.gz)"
    [ ! -f "$DIR/$stamp.sent" ] || continue
    url="${R2_ENDPOINT%/}/$R2_BUCKET/$stamp.archive.gz"
    # Looked for first: a bucket with a lock rule does not let the same name be written twice.
    if ! in_r2 "$url" "$copy"; then
      sum="$(sha256sum "$copy" | cut -d' ' -f1)"
      if ! r2 --upload-file "$copy" --header "x-amz-content-sha256: $sum" --output /dev/null "$url" \
        2> "$WORK/r2.log" || ! in_r2 "$url" "$copy"; then
        cat "$WORK/r2.log"
        log "ERROR $stamp is on this server but not in R2; it will be tried again on the next run"
        exit 1
      fi
    fi
    touch "$DIR/$stamp.sent"
    log "OK $stamp is in R2"
  done
fi

# Old copies: the first of each month always stays, and so does one that is still to be sent.
doing="deleting old copies"
seen=
for old in "$DIR"/rayrecords-[0-9]*.archive.gz; do
  stamp="$(basename "$old" .archive.gz)"
  month="${stamp:11:6}"
  if [ "$month" != "$seen" ]; then
    seen="$month"
    continue
  fi
  [ -z "$r2_on" ] || [ -f "$DIR/$stamp.sent" ] || continue
  if [ -n "$(find "$old" -mtime "+$KEEP_DAYS")" ]; then
    rm -f "$old" "$DIR/$stamp.sha256" "$DIR/$stamp.sent"
    log "deleted $stamp, older than $KEEP_DAYS days"
  fi
done

rm -f "$DIR/LAST_ERROR"
