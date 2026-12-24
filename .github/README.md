# Sonjj Agents

A fork of [Craft Agents](https://github.com/craft-ai-agents/craft-agents-oss) with a few extra features,
kept in sync with upstream. Apart from online sharing, which is turned off, everything Craft Agents does works the same here; the
[upstream README](../README.md) is the guide to the app itself.

Sonjj Agents is an independent project. It is not affiliated with or endorsed by Craft Docs Ltd.;
"Craft" and "Craft Agents" are their trademarks.

## What this fork adds

- **Custom skills and sources folders**: a workspace can load them from any folder, for example one
  shared between workspaces or kept in a git repo.
- **Sessions remember the last working directory** you picked.
- **Auto working directory**: a new chat's first message moves the session to the project folder it is
  about, or to a task folder inside it, picked from a list you keep per workspace. Off by default.
- **`AGENTS.md` from external working directories** is read when a session works outside the
  workspace folder.
- **Gemini and Vertex AI** accept the tool list.
- **Self-hosted server on the LAN**: plain `ws://` connections, automatic reconnect after sleep,
  unlock or a network change.
- **Its own name, icon and bundle id**, updates from this repository instead of Craft's servers, and no chats or pages
  uploaded to them. Signing in to a source (Google, Slack, an MCP server...) still returns through Craft's
  relay.

[FEATURES.md](../FEATURES.md) describes the features and
[CHANGELOG.md](../CHANGELOG.md) has notes on the releases. Sonjj Agents has its own version numbers; each
release names the Craft Agents version it is built on.

## Download

Get the latest build from [Releases](https://github.com/mr-sonj/sonjj-agents/releases/latest):

| System | File |
|---|---|
| macOS, Apple Silicon | `Sonjj-Agents-arm64.dmg` |
| Windows x64 | `Sonjj-Agents-x64.exe` |
| Linux x64 | `Sonjj-Agents-x64.AppImage` |
| Headless server | `Sonjj-Agents-server-linux-x64.tar.gz`, `Sonjj-Agents-server-darwin-arm64.tar.gz` |

There is no Intel Mac build; [build it yourself](#build-from-source) with `build-dmg.sh x64`.
`SHA256SUMS.txt` lists the checksums: `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`.

The macOS app is **signed and notarized**, so it opens like any other app. The Windows and Linux
builds are **not signed**, so the system warns the first time you open them:

- **Windows**: when SmartScreen stops the installer, click **More info** → **Run anyway**.
- **Linux**: `chmod +x Sonjj-Agents-x64.AppImage`, then run it. Some distributions need `libfuse2`
  for AppImages.
- **macOS, a build you made yourself** (not signed): open the app once, then go to System Settings →
  Privacy & Security and click **Open Anyway**. Or, in Terminal:
  `xattr -dr com.apple.quarantine "/Applications/Sonjj Agents.app"`.

The app updates itself from this repository's releases: it checks when it starts, downloads a new
version in the background and installs it when you click **Restart** or quit the app. To check at any
other time, use **Check for updates**. Version 0.16.5-mod.1 and builds you make yourself do not update
themselves; install a newer release by hand.

### Next to the official app

Since 1.2.0 Sonjj Agents has its own data folder (`~/.sonjj-agents`) and links (`sonjjagents://`), so both apps
can be installed on one machine. The first start copies your workspaces, sessions and sign-ins from
`~/.craft-agent`; the original stays as it is, and later changes in one app do not show up in the other. Keep
`~/.craft-agent` if you want to continue older chats: some of them still run in it.

### Headless server

```bash
mkdir sonjj-agents-server
tar -xzf Sonjj-Agents-server-linux-x64.tar.gz -C sonjj-agents-server
cd sonjj-agents-server
CRAFT_SERVER_TOKEN=$(openssl rand -hex 32) ./start.sh    # this machine only (127.0.0.1)
```

To reach it from other machines, either set up TLS (`CRAFT_RPC_TLS_CERT`, `CRAFT_RPC_TLS_KEY`) or, on
a LAN you trust, accept plain `ws://` explicitly. Without one of the two the server refuses to listen
on a network address, because the token would cross the network in cleartext:

```bash
CRAFT_SERVER_TOKEN=$(openssl rand -hex 32) CRAFT_RPC_HOST=0.0.0.0 ./start.sh --allow-insecure-bind
```

On Linux, `sudo ./install.sh --systemd` sets it up as a service. The service listens on 127.0.0.1
only; to serve the LAN, edit `/etc/systemd/system/craft-server.service` the same way (host, TLS or
`--allow-insecure-bind` on `ExecStart`). The other settings (`CRAFT_*` variables) are the same as
upstream's; see [Remote Server](../README.md#remote-server-headless) in the upstream README. Unlike
the official app, this fork's app can connect to a plain `ws://` server.

The server does not update itself. From its folder:

```bash
./update.sh               # update to the latest release; --check only looks
./update.sh --rollback    # go back to the version before
```

It checks the download, starts the new version once on a spare port, and replaces the old one only if that
works. Your data folder, `.env` and `docker-compose.yml` stay as they are. Restart the server afterwards; with
the systemd service, run `sudo ./update.sh` and it restarts the service for you, or puts the old version back
if the new one does not stay up. With Docker, run `docker compose up -d --build` after it.

Version 1.0.0 came without the script. Get it once, in the server's folder:

```bash
curl -fsSLO https://raw.githubusercontent.com/mr-sonj/sonjj-agents/main/scripts/sonjj/server-update/update.sh
chmod +x update.sh
```

## Build from source

You need [Bun](https://bun.sh) 1.3 or later (releases use 1.3.10) and git.

```bash
git clone https://github.com/mr-sonj/sonjj-agents.git
cd sonjj-agents
bun install
bun run electron:start                                  # run the app from source
```

A source checkout still says "Craft Agents": the rename is applied right before packaging, so the
code stays easy to sync with upstream. To build installers like the released ones:

```bash
bun run scripts/apply-branding.ts                       # rewrites the checkout; don't commit it
apps/electron/scripts/build-dmg.sh arm64                # macOS (x64 for Intel)
apps/electron/scripts/build-linux.sh x64                # Linux
powershell -ExecutionPolicy Bypass -File apps/electron/scripts/build-win.ps1   # Windows
bun run scripts/build-server.ts --compress              # headless server for this machine
git checkout -- . && git clean -fd apps/electron/resources   # undo the branding afterwards
```

Output lands in `apps/electron/release/` (apps) and `dist/` (server). If electron-builder runs out
of memory on macOS, set `CRAFT_DMG_STAGING=1`. [branding/README.md](../branding/README.md) explains
what the branding step changes.

## Staying up to date

`main` is the only branch: upstream plus every feature, and what releases are built from. Each update is one
commit on top of the last, so `git pull` is enough to update a clone.

## License

Apache License 2.0, like upstream: see [LICENSE](../LICENSE) and [NOTICE](../NOTICE). Based on Craft Agents,
Copyright 2026 Craft Docs Ltd.; modifications Copyright 2026 Sonjj. Both files ship with the app and the
server (`resources/legal/`), and Settings → About links to them. Report security
issues as described in [SECURITY.md](../SECURITY.md).
