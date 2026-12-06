#!/usr/bin/env bash
set -euo pipefail

if [[ ${MOA_DOCKER_SHARED_LOCK_READY:-0} != 1 ]]; then
  echo 'Skipping Docker build cache cleanup: the shared deployment lock is not confirmed.'
  exit 0
fi

max_age=${MOA_DOCKER_CACHE_MAX_AGE:-168h}
exec 9>> "$HOME/.moa-frontend-deploy.lock"
flock -n -E 75 9 || {
  status=$?
  if (( status == 75 )); then
    echo 'Skipping Docker build cache cleanup: a deployment or cleanup is running.'
    exit 0
  fi
  exit "$status"
}

echo "Disk space before pruning dangling build cache older than $max_age:"
df -h /
prune_status=0
sudo -n docker builder prune --force --filter "until=$max_age" || prune_status=$?
echo 'Disk space after Docker build cache cleanup:'
df -h /
exit "$prune_status"
