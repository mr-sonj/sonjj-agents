# Branding

Sonjj Agents is a fork of [Craft Agents](https://github.com/craft-ai-agents/craft-agents-oss). Craft's
[trademark policy](../TRADEMARK.md) asks forks to ship under their own name, icon and bundle id, so
release builds are branded here. The source keeps upstream's names so syncing with upstream stays
conflict-free; the rename is applied to a checkout right before building.

```bash
bun run scripts/apply-branding.ts --dry-run   # list what would change
bun run scripts/apply-branding.ts             # rewrite the checkout in place (do not commit the result)
bun run scripts/apply-branding.ts --release-version 1.0.0   # the same, for a published release
```

Then build as usual (for example `apps/electron/scripts/build-dmg.sh arm64`). The script fails if an
upstream file no longer matches what it expects, so a release cannot silently ship Craft branding;
`bun test scripts/__tests__/apply-branding.test.ts` checks the same rules without writing anything.

## What changes

- Name, bundle id, copyright, author and download file names (`brand.json`), including the build
  scripts that look for those files.
- App icons, the web UI icons and the in-app logo (`assets/`). The macOS 26 asset catalog is removed;
  macOS uses `icon.icns` instead.
- The package details of the headless server and its Docker image, the CLI help, and the client name
  sent when fetching web pages, icons and GitHub pull requests.
- The DMG window background, the logo on the sign-in result page, and the guides bundled for the agent.
- Online sharing is off: chats and pages are not uploaded to thecraftagents.com. What was shared before
  can still be opened, revoked and unpublished. To publish pages to a server of your own, set
  `CRAFT_PAGES_SHARE_API_URL` and `CRAFT_FEATURE_PAGES_SHARING=1`. `--only-sharing` makes just this
  change and keeps the Craft Agents name.
- Updates: Craft's feed is removed from `electron-builder.yml`. With `--release-version` the app
  updates itself from this fork's GitHub releases. Without it the app has no feed, and
  "Check for updates" opens the releases page. The app refuses any feed but this one
  (`apps/electron/src/main/update-feed.ts`), so a build that still names Craft's never uses it.

- Version and What's New: both come from [CHANGELOG.md](../CHANGELOG.md). Its newest `## <x.y.z>` section
  is the version being built, and its sections replace Craft's release notes in the app.
- Data folder and links: the app keeps its data in `~/.sonjj-agents` and opens `sonjjagents://` links. On the
  first start it copies an existing `~/.craft-agent` and leaves the original as it is
  (`packages/shared/src/sonjj/data-folder/`). Docker images stay on `/root/.craft-agent`, where existing volumes are
  mounted.
- License: Settings → About names the Craft Agents version the app is built on and links to the license
  and notices, which also ship in the app under `resources/legal/`.

## What stays

- Craft's version number in the root and the other packages. Nothing compares it with the app's version.
- `CRAFT_*` environment variables and internal package names. `CRAFT_CONFIG_DIR` still picks another data
  folder; nothing is copied then.
- Signing in to a source (Google, Microsoft, Slack, MCP) returns through Craft's relay at
  thecraftagents.com, the redirect address those apps are registered with. For an MCP source,
  `mcp.oauthRelay: false` skips it.
- Links to the official Craft Agents documentation at thecraftagents.com, and mentions of Craft
  (the documents app) as a source you can connect.

## Changing the artwork

`generate-assets.ts` draws the icons and logos from the pixel grids at its top. Edit them, then run
`bun run branding/generate-assets.ts` and commit `assets/`. It needs no image tools and runs on any OS.
