#!/usr/bin/env bash
# Run the headless server from source with the settings in .env.server.local (copy .env.server.example).
# `bun run server:start` does not read that file.
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
exec bun --env-file=.env.server.local run packages/server/src/index.ts "$@"
