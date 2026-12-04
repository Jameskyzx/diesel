#!/bin/bash
# Pull the newest Diesel database dump from the VPS to this Mac and keep the last 30.
# Source: scripts/ops/db-backup/pull.sh. Installed at ~/Library/Application Support/diesel-db-backup/pull.sh; run by launchd.
set -Eeuo pipefail
umask 077
DEST="${HOME}/Backups/diesel-db"
KEEP=30
mkdir -p "${DEST}"
chmod 700 "${DEST}"
log() { echo "$(date -u +%FT%TZ) $*" >> "${DEST}/pull.log"; }
tmp=$(mktemp -d "${DEST}/.incoming.XXXXXX")
trap 'rm -rf "${tmp}"' EXIT
if ! /usr/bin/ssh -T -i "${HOME}/.ssh/diesel_db_backup_pull" -F /dev/null -o BatchMode=yes -o IdentitiesOnly=yes \
  -o StrictHostKeyChecking=yes -o UserKnownHostsFile="${HOME}/.ssh/known_hosts" -o ConnectTimeout=20 \
  -o ServerAliveInterval=15 diesel-backup@111.228.50.85 > "${tmp}/latest.tar"; then
  log "FAILED: could not fetch backup"; exit 1
fi
/usr/bin/tar -xf "${tmp}/latest.tar" -C "${tmp}"
rm -f "${tmp}/latest.tar"
cd "${tmp}"
dumps=(diesel-*.dump)
[ "${#dumps[@]}" -eq 1 ] && [ -f "${dumps[0]}.sha256" ] || { log "FAILED: unexpected archive content"; exit 1; }
f="${dumps[0]}"
/usr/bin/shasum -a 256 -c "${f}.sha256" > /dev/null || { log "FAILED: checksum mismatch for ${f}"; exit 1; }
if [ -e "${DEST}/${f}" ]; then
  log "already have ${f}"
else
  mv "${f}" "${f}.sha256" "${DEST}/"
  log "saved ${f} ($(stat -f %z "${DEST}/${f}") bytes)"
fi
cd "${DEST}"
ls -1 diesel-*.dump 2>/dev/null | sort -r | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f -- "${old}" "${old}.sha256"; done
