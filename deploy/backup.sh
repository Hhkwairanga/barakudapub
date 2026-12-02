#!/usr/bin/env bash
# Run as root. Contains private customer data: move encrypted copies off-server.
set -euo pipefail
umask 077
[[ $EUID -eq 0 ]] || { echo 'Run with sudo.' >&2; exit 1; }
backup_dir="/var/backups/barakuda/$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 700 "$backup_dir"
# Stop writes for a consistent database + uploaded-file snapshot.
was_running=0
if systemctl is-active --quiet barakuda; then
  was_running=1
  systemctl stop barakuda
fi
trap 'if [[ $was_running -eq 1 ]]; then systemctl start barakuda; fi' EXIT
runuser -u postgres -- pg_dump --format=custom barakuda > "$backup_dir/database.dump"
tar -C /var/lib/barakuda -czf "$backup_dir/media.tar.gz" media
readlink -f /opt/barakuda/current > "$backup_dir/release.txt"
sha256sum "$backup_dir/database.dump" "$backup_dir/media.tar.gz" > "$backup_dir/SHA256SUMS"
echo "Backup created: $backup_dir"
