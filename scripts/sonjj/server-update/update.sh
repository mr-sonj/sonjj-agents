#!/bin/bash
# Updates the Sonjj Agents server in this folder from its GitHub releases.
#
#   ./update.sh              update to the latest release
#   ./update.sh --check      only say whether there is a newer one
#   ./update.sh v1.0.0       install this release
#   ./update.sh --rollback   go back to the version before the last update
#
# The new version is started once on a spare port with an empty data folder, and replaces the old one
# only if it answers. Your .env, docker-compose.yml and data folder are left alone. A service made by
# `install.sh --systemd` is restarted (run this with sudo then); otherwise restart the server yourself.
set -euo pipefail

REPO="${SONJJ_UPDATE_REPO:-https://github.com/mr-sonj/sonjj-agents}"
CHECK_PORT="${SONJJ_UPDATE_CHECK_PORT:-19100}"
SERVICE=craft-server
WORK=.update            # download and unpack here: same disk, so the swap is only renames
PREVIOUS=.previous
TRIAL_PID=""
SWAP_FROM=""            # set while files are being swapped: where the new ones come from
SWAPPED=()

die() { echo "Error: $*" >&2; exit 1; }

cleanup() {
  trap '' INT TERM HUP
  if [ -n "$TRIAL_PID" ]; then kill "$TRIAL_PID" 2>/dev/null || true; wait "$TRIAL_PID" 2>/dev/null || true; fi
  if [ -n "$SWAP_FROM" ] && ! undo_swap; then
    echo "Error: could not put every file back. The rest is in $PWD/$WORK: do not delete it." >&2
    return
  fi
  rm -rf "$WORK"
}

present() { [ -e "$1" ] || [ -L "$1" ]; }

# is_newer <a> <b>: a comes after b. A beta comes before the final version of the same number.
is_newer() {
  local v keys=()
  for v in "$1" "$2"; do
    case "$v" in
      *-*) keys+=("${v%%-*}.0.${v##*[!0-9]}") ;;
      *) keys+=("$v.1.0") ;;
    esac
  done
  [ "${keys[0]}" != "${keys[1]}" ] && [ "$(printf '%s\n' "${keys[@]}" | sort -V | tail -n 1)" = "${keys[0]}" ]
}

version_in() {
  sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$1/packages/server/package.json" 2>/dev/null | head -1
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | awk '{ print $1 }'
}

answers() { curl -s -m 2 -o /dev/null "http://127.0.0.1:$CHECK_PORT/"; }

# Starts the unpacked version next to the running one
try_new_version() {
  local i
  ! answers || die "port $CHECK_PORT is in use; set SONJJ_UPDATE_CHECK_PORT to a free one."
  mkdir "$WORK/config"
  env -u CRAFT_RPC_TLS_CERT -u CRAFT_RPC_TLS_KEY -u CRAFT_RPC_TLS_CA \
    CRAFT_CONFIG_DIR="$PWD/$WORK/config" CRAFT_RPC_HOST=127.0.0.1 CRAFT_RPC_PORT="$CHECK_PORT" \
    CRAFT_SERVER_TOKEN="$(openssl rand -hex 32)" "$WORK/new/start.sh" >"$WORK/log" 2>&1 &
  TRIAL_PID=$!
  for i in $(seq 1 45); do
    kill -0 "$TRIAL_PID" 2>/dev/null || break
    if answers; then
      kill "$TRIAL_PID"; wait "$TRIAL_PID" 2>/dev/null || true; TRIAL_PID=""
      return 0
    fi
    sleep 1
  done
  grep -v 'TOKEN=' "$WORK/log" | tail -20 >&2 || true
  return 1
}

# swap_in <folder>: its files take the place of the current ones, which go to .previous.
# If it stops halfway, cleanup puts everything back.
swap_in() {
  local path name
  SWAP_FROM="$1"
  SWAPPED=()
  mkdir "$WORK/old"
  for path in "$1"/* "$1"/.[!.]*; do
    present "$path" || continue
    name="$(basename "$path")"
    if [ "$name" = docker-compose.yml ] && [ -e "$name" ]; then continue; fi    # may hold your settings
    SWAPPED+=("$name")
    if present "$name"; then mv "$name" "$WORK/old/$name"; fi
    mv "$path" "$name"
  done
  if [ -e "$PREVIOUS" ]; then mv "$PREVIOUS" "$WORK/older"; fi
  mv "$WORK/old" "$PREVIOUS"
  SWAP_FROM=""
  rm -rf "$WORK/older"
}

# Goes by where each file is now, so it works from any point. No .update/old: the swap had not
# begun or was complete, and the files in place are one whole version.
undo_swap() {
  local name failed=0
  if [ -d "$WORK/old" ]; then
    for name in ${SWAPPED[@]+"${SWAPPED[@]}"}; do
      if ! present "$SWAP_FROM/$name" && present "$name"; then
        mv "$name" "$SWAP_FROM/$name" || { failed=1; continue; }
      fi
      if present "$WORK/old/$name"; then mv "$WORK/old/$name" "$name" || failed=1; fi
    done
  fi
  if [ ! -e "$PREVIOUS" ]; then
    if [ -e "$WORK/older" ]; then
      mv "$WORK/older" "$PREVIOUS" || failed=1
    elif [ -e "$WORK/back" ]; then
      mv "$WORK/back" "$PREVIOUS" || failed=1
    fi
  fi
  return "$failed"
}

service_runs_here() {
  command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet "$SERVICE" \
    && systemctl cat "$SERVICE" 2>/dev/null | grep -qF "ExecStart=$PWD/"
}

# Running, and still the same process a while later: the unit restarts a server that crashes
restart_service() {
  local pid
  systemctl restart "$SERVICE" || return 1
  sleep "${SONJJ_UPDATE_SETTLE:-4}"
  pid="$(systemctl show -p MainPID --value "$SERVICE")"
  sleep "${SONJJ_UPDATE_SETTLE:-4}"
  systemctl is-active --quiet "$SERVICE" && [ "$pid" = "$(systemctl show -p MainPID --value "$SERVICE")" ]
}

go_back() {
  SWAP_FROM="$WORK/back"
  SWAPPED=()
  mv "$PREVIOUS" "$WORK/back"
  swap_in "$WORK/back"
}

finish() {
  local now="$1" before="$2"
  if [ "$SERVICE_HERE" = 0 ]; then
    echo "Installed $now. Restart the server to use it. To go back: ./update.sh --rollback"
    return
  fi
  echo "Restarting the $SERVICE service..."
  if restart_service; then
    echo "Now running $now. To go back: sudo ./update.sh --rollback"
    return
  fi
  go_back
  restart_service || die "$now did not start, and neither did $before. See: journalctl -u $SERVICE"
  die "$now did not start as a service, so $before is back. See: journalctl -u $SERVICE"
}

main() {
  local arg tag="" asked=0 check=0 rollback=0 platform asset current target expected
  cd "$(cd "$(dirname "$0")" && pwd)"
  for arg in "$@"; do
    case "$arg" in
      --check) check=1 ;;
      --rollback) rollback=1 ;;
      v[0-9]*) tag="$arg"; asked=1 ;;
      *) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
    esac
  done

  current="$(version_in .)"
  [ -n "$current" ] && [ -x start.sh ] || die "$PWD is not an unpacked Sonjj Agents server."

  if [ "$check" = 0 ]; then
    SERVICE_HERE=0
    if service_runs_here; then
      SERVICE_HERE=1
      [ "$(id -u)" = 0 ] || [ -n "${SONJJ_UPDATE_ANY_USER:-}" ] || die "the $SERVICE service runs from here: use sudo ./update.sh"
    fi
    if [ -d "$WORK/old" ] || [ -d "$WORK/back" ]; then
      die "another update is running, or one was cut off. If it was cut off, files of your version are in $PWD/$WORK/old and $PWD/$WORK/back: move them back before you delete $WORK."
    fi
    mkdir "$WORK" 2>/dev/null || die "another update is running (if not, delete $PWD/$WORK)."
    trap cleanup EXIT
  fi

  if [ "$rollback" = 1 ]; then
    target="$(version_in "$PREVIOUS")"
    [ -n "$target" ] || die "there is no previous version here."
    [ "$check" = 0 ] || { echo "Installed: $current. Previous: $target."; exit 0; }
    go_back
    finish "$target" "$current"
    exit 0
  fi

  if [ -z "$tag" ]; then
    tag="$(basename "$(curl -fsSIL --retry 3 -o /dev/null -w '%{url_effective}' "$REPO/releases/latest")")"
  fi
  [[ "$tag" =~ ^v[0-9][A-Za-z0-9.-]*$ ]] || die "could not read the latest version from $REPO."
  target="${tag#v}"
  echo "Installed: $current. Release: $target."
  if [ "$current" = "$target" ]; then echo "Nothing to update."; exit 0; fi
  if [ "$asked" = 0 ] && is_newer "$current" "$target"; then
    echo "The installed version is newer than the latest release. To install that one anyway: ./update.sh $tag"
    exit 0
  fi
  [ "$check" = 0 ] || exit 0

  case "$(uname -s)/$(uname -m)" in
    Darwin/arm64) platform=darwin-arm64 ;;
    Linux/x86_64) platform=linux-x64 ;;
    *) die "there is no server release for $(uname -s)/$(uname -m); build it from source." ;;
  esac
  asset="Sonjj-Agents-server-$platform.tar.gz"

  echo "Downloading $asset..."
  curl -fsSL --retry 3 -o "$WORK/SHA256SUMS.txt" "$REPO/releases/download/$tag/SHA256SUMS.txt"
  curl -fsSL --retry 3 -o "$WORK/$asset" "$REPO/releases/download/$tag/$asset"
  expected="$(awk -v f="$asset" '{ sub(/^\*/, "", $2) } $2 == f { print $1 }' "$WORK/SHA256SUMS.txt")"
  [ -n "$expected" ] && [ "$(sha256 "$WORK/$asset")" = "$expected" ] || die "the checksum does not match; nothing was changed."

  mkdir "$WORK/new"
  tar --no-same-owner -xzf "$WORK/$asset" -C "$WORK/new"
  rm "$WORK/$asset"
  if [ "$(id -u)" = 0 ]; then chown -R "$(ls -ld . | awk '{ print $3 ":" $4 }')" "$WORK/new"; fi

  echo "Checking that $target starts..."
  try_new_version || die "$target does not start on this machine; nothing was changed."

  swap_in "$WORK/new"
  finish "$target" "$current"
}

# Read whole before running: the update replaces this file
main "$@"; exit
