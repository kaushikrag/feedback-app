#!/usr/bin/env bash
# Runs ON THE APP SERVER. Jenkins pipes this script over SSH:
#   ssh ubuntu@APP_HOST "bash -s -- <release_id>" < deploy/deploy.sh
#
# Layout on the server:
#   /opt/feedback/shared/.env        secrets (created once by hand)
#   /opt/feedback/releases/<id>/     one folder per build
#   /opt/feedback/current  ->        symlink to the live release (Nginx + PM2 use it)
set -euo pipefail

RELEASE_ID="${1:?usage: deploy.sh <release_id>}"
BASE_DIR="/opt/feedback"
ARCHIVE="/tmp/feedback-${RELEASE_ID}.tar.gz"
RELEASE_DIR="${BASE_DIR}/releases/${RELEASE_ID}"
KEEP_RELEASES=5

echo "==> Deploying release ${RELEASE_ID}"

if [[ ! -f "${BASE_DIR}/shared/.env" ]]; then
  echo "ERROR: ${BASE_DIR}/shared/.env is missing. Create it before deploying." >&2
  exit 1
fi

echo "==> Extracting archive"
rm -rf "${RELEASE_DIR}"
mkdir -p "${RELEASE_DIR}"
tar -xzf "${ARCHIVE}" -C "${RELEASE_DIR}"
rm -f "${ARCHIVE}"
ln -sfn "${BASE_DIR}/shared/.env" "${RELEASE_DIR}/backend/.env"

echo "==> Installing backend production dependencies"
cd "${RELEASE_DIR}/backend"
npm ci --omit=dev --no-audit --no-fund

# If the migration fails, the script stops here and the old release keeps running.
echo "==> Running database migration"
npm run migrate

echo "==> Switching current -> ${RELEASE_DIR}"
ln -sfn "${RELEASE_DIR}" "${BASE_DIR}/current"

echo "==> Restarting API with PM2"
# delete + start (instead of reload) so PM2 picks up the new release path.
pm2 delete feedback-api >/dev/null 2>&1 || true
pm2 start "${BASE_DIR}/current/backend/ecosystem.config.js"
pm2 save >/dev/null

echo "==> Health check"
for attempt in $(seq 1 15); do
  if curl -fsS http://127.0.0.1:5000/api/health >/dev/null; then
    echo "API is healthy (attempt ${attempt})"
    break
  fi
  if [[ "${attempt}" -eq 15 ]]; then
    echo "ERROR: API failed health check. Recent logs:" >&2
    pm2 logs feedback-api --lines 30 --nostream >&2 || true
    exit 1
  fi
  sleep 2
done

echo "==> Removing old releases (keeping ${KEEP_RELEASES})"
ls -1dt "${BASE_DIR}"/releases/*/ | tail -n +"$((KEEP_RELEASES + 1))" | xargs -r rm -rf

echo "==> Release ${RELEASE_ID} deployed"
