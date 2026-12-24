#!/usr/bin/env bash
# Unpacks a server archive outside the repository, starts it with an empty config folder and waits
# for its port to answer. Usage: check-server-archive.sh <archive.tar.gz>
set -euo pipefail

port="${CHECK_PORT:-5019}"
dir="$(mktemp -d)"
pid=""
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -rf "$dir"
}
trap cleanup EXIT

mkdir "$dir/server" "$dir/config"
tar -xzf "$1" -C "$dir/server"

CRAFT_CONFIG_DIR="$dir/config" CRAFT_RPC_HOST=127.0.0.1 CRAFT_RPC_PORT="$port" \
  CRAFT_SERVER_TOKEN="$(openssl rand -hex 32)" "$dir/server/start.sh" >"$dir/log" 2>&1 &
pid=$!

for _ in $(seq 1 45); do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  # A plain HTTP request to the WebSocket port gets 426 Upgrade Required
  if curl -s -m 2 -o /dev/null "http://127.0.0.1:$port/"; then
    echo "The server started and answers on port $port."
    exit 0
  fi
  sleep 1
done
echo "::error::The server from $1 did not start" >&2
grep -v 'TOKEN=' "$dir/log" | tail -40 >&2
exit 1
