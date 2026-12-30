#!/usr/bin/env bun
/**
 * Apply the fork's branding (branding/brand.json, branding/assets/) to the working tree
 * before a release build: app name, bundle id, icons, logos, update feed, and no uploads of
 * chats or pages to Craft's servers.
 *
 *   bun run scripts/apply-branding.ts            # rewrite files in place
 *   bun run scripts/apply-branding.ts --dry-run  # list what would change
 *   bun run scripts/apply-branding.ts --release-version 1.0.0  # a published release: the app also updates itself
 *   bun run scripts/apply-branding.ts --only-sharing  # keep the Craft name, just turn off uploads
 *
 * The app's version and its What's New come from CHANGELOG.md: the newest `## <version>` section is
 * the version being built. Craft's version stays in the other package.json files.
 *
 * Run it on a fresh checkout (CI) and do not commit the result: keeping the rename out of the
 * source keeps upstream syncs free of conflicts. Every rule must find its upstream pattern (or
 * its already-branded form), so an upstream change fails the build instead of shipping Craft
 * branding. Running it twice is a no-op.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { Glob } from 'bun'

export interface Brand {
  name: string
  agentName: string
  appId: string
  /** Folder in the user's home that holds everything the app stores. */
  dataFolder: string
  /** Scheme of links that open the app (`<scheme>://settings`). */
  urlScheme: string
  artifactPrefix: string
  author: string
  homepage: string
  description: string
  copyright: string
  coAuthor: string
}

export interface BrandingPlan {
  /** Repo-relative path → new content. */
  writes: Map<string, string | Buffer>
  /** Repo-relative files or directories to remove. */
  deletes: string[]
}

/** Files whose "Craft Agent(s)" text is renamed. Tests keep upstream wording. */
const RENAME_GLOBS = [
  'apps/electron/src/**/*.{ts,tsx,html,json}',
  'apps/webui/src/**/*.{ts,tsx,html,json}',
  'apps/cli/src/**/*.ts',
  'packages/*/src/**/*.{ts,tsx,json}',
  'apps/electron/scripts/*.{sh,ps1,cjs,ts}',
  'scripts/build/*.ts',
  'scripts/build-server.ts',
  'scripts/browser-tool.ts',
  'scripts/install-server.sh',
  'apps/electron/electron-builder.yml',
  'apps/electron/resources/docs/*.md',
  'apps/electron/resources/themes/*.json',
  'apps/electron/resources/tool-icons/tool-icons.json',
  'apps/electron/resources/config-defaults.json',
  'apps/*/package.json',
  'packages/*/package.json',
  'Dockerfile.server',
]
const RENAME_SKIP_PATH = /(^|\/)__tests__\/|\.(test|spec|isolated)\.[jt]sx?$|(^|[\\/])sonjj[\\/]data-folder[\\/]/

/** Lines that credit Craft or point at its sites keep their wording ("the Craft Agents docs live at ..."). */
const KEEP_LINE = /thecraftagents\.com|craft\.do/

/** Branding asset → app file it replaces. The target must exist, so a moved upstream icon is noticed. */
const ASSET_COPIES: Array<[string, string]> = [
  ['icon.icns', 'apps/electron/resources/icon.icns'],
  ['icon.ico', 'apps/electron/resources/icon.ico'],
  ['icon.png', 'apps/electron/resources/icon.png'],
  ['icon.svg', 'apps/electron/resources/icon.svg'],
  ['icon-1024.png', 'apps/electron/resources/source.png'],
  ['icon.svg', 'apps/electron/resources/tool-icons/craft-agent.svg'],
  ['icon.svg', 'apps/electron/src/renderer/assets/craft_logo_c.svg'],
  ['dmg-background.tiff', 'apps/electron/resources/dmg-background.tiff'],
  ['dmg-background.png', 'apps/electron/resources/dmg-background.png'],
  ['dmg-background@2x.png', 'apps/electron/resources/dmg-background@2x.png'],
  ['icon.svg', 'apps/webui/src/public/favicon.svg'],
  ['web/favicon.ico', 'apps/webui/src/public/favicon.ico'],
  ['web/apple-touch-icon.png', 'apps/webui/src/public/apple-touch-icon.png'],
  ['web/icon-192.png', 'apps/webui/src/public/icon-192.png'],
  ['web/icon-512.png', 'apps/webui/src/public/icon-512.png'],
]

/** Craft artwork with no replacement: the macOS 26 asset catalog (falls back to icon.icns) and logo files. */
const DELETES = [
  'apps/electron/resources/Assets.car',
  'apps/electron/resources/icon.icon',
  'apps/electron/resources/craft-logos',
]

const RELEASE_NOTES_DIR = 'apps/electron/resources/release-notes'

/** Shipped inside every build: the Apache license asks for a copy of it and of the notices. */
const LEGAL_FILES: Array<[string, string]> = [
  ['LICENSE', 'apps/electron/resources/legal/LICENSE.txt'],
  ['NOTICE', 'apps/electron/resources/legal/NOTICE.txt'],
]

/** In-app logo components and the SVG whose viewBox/path they take. */
const LOGO_COMPONENTS: Array<[string, string]> = [
  ['apps/electron/src/renderer/components/icons/CraftAgentsSymbol.tsx', 'symbol.svg'],
  ['apps/electron/src/renderer/components/icons/CraftAgentsLogo.tsx', 'logo.svg'],
]

/** Interface strings that call the app just "Craft" (elsewhere "Craft" is the documents app). */
const SHORT_NAME_KEYS = /^\s*"(menu\.craftMenu|onboarding\.reauth\.expired|onboarding\.reauth\.loginWithCraft)":/

const SHARING_OFF = 'Online sharing is turned off in this build.'

/**
 * Edits that turn off uploads to thecraftagents.com: shared chats and published pages. What is
 * already online can still be opened, revoked and unpublished.
 */
const SHARING_RULES: Array<{ file: string; pattern: RegExp; replacement: string; done: RegExp }> = [
  {
    file: 'packages/shared/src/feature-flags.ts',
    pattern: /(export function isPagesSharingEnabled\(\): boolean \{[^}]*)return true;/,
    replacement: '$1return false;',
    done: /export function isPagesSharingEnabled\(\): boolean \{[^}]*return false;/,
  },
  ...['shareToViewer', 'updateShare'].map(method => ({
    file: 'packages/server-core/src/handlers/rpc/sessions.ts',
    pattern: new RegExp(`(case '${method}':\\n\\s+)return sessionManager\\.${method}\\(sessionId\\)`),
    replacement: `$1return { success: false, error: '${SHARING_OFF}' }`,
    done: new RegExp(`case '${method}':\\n\\s+return \\{ success: false`),
  })),
  {
    file: 'apps/electron/src/renderer/components/app-shell/SessionMenu.tsx',
    pattern: /\{!sharedUrl \? \(\s*<MenuItem onClick=\{actions\.share\}>[\s\S]*?<\/MenuItem>\s*\) : \(/,
    replacement: '{!sharedUrl ? null : (',
    done: /\{!sharedUrl \? null : \(/,
  },
  {
    file: 'apps/electron/src/renderer/components/app-shell/CompactSessionMenu.tsx',
    pattern: /\{!sharedUrl \? \(\s*<Row [^\n]*onTap=\{onShare\} \/>\s*\) : \(/,
    replacement: '{!sharedUrl ? null : (',
    done: /\{!sharedUrl \? null : \(/,
  },
  {
    file: 'apps/electron/src/renderer/components/app-shell/chat-header/ChatHeader.tsx',
    pattern: /\{item && !compact && <ChatShareMenu /,
    replacement: '{item?.sharedUrl && !compact && <ChatShareMenu ',
    done: /\{item\?\.sharedUrl && !compact && <ChatShareMenu /,
  },
  // "Update share" uploads the chat again
  {
    file: 'apps/electron/src/renderer/components/app-shell/SessionMenuParts.tsx',
    pattern: /\n *<MenuItem onClick=\{onUpdateShare\}>[\s\S]*?<\/MenuItem>/,
    replacement: '',
    done: /^(?![\s\S]*sessionMenu\.updateShare)/,
  },
  {
    file: 'apps/electron/src/renderer/components/app-shell/CompactSessionMenu.tsx',
    pattern: /\n *<Row [^\n]*onTap=\{onUpdateShare\} \/>/,
    replacement: '',
    done: /^(?![\s\S]*sessionMenu\.updateShare)/,
  },
  {
    file: 'apps/electron/src/renderer/components/app-shell/chat-header/ChatShareMenu.tsx',
    pattern: /\n *<StyledDropdownMenuItem onClick=\{actions\.updateShare\}>[\s\S]*?<\/StyledDropdownMenuItem>/,
    replacement: '',
    done: /^(?![\s\S]*sessionMenu\.updateShare)/,
  },
]

export function loadBrand(root: string): Brand {
  return JSON.parse(readFileSync(join(root, 'branding/brand.json'), 'utf8'))
}

/**
 * The fork's releases in CHANGELOG.md, newest first. Sections named `<Craft version>-mod.<n>` are from
 * before the fork had its own version numbers and are left out.
 */
export function parseChangelog(text: string): Array<{ version: string; notes: string }> {
  return text.split(/^## /m).slice(1).flatMap(section => {
    const end = section.indexOf('\n')
    const version = section.slice(0, end === -1 ? undefined : end).trim()
    const notes = end === -1 ? '' : section.slice(end).trim()
    return /^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(version) ? [{ version, notes }] : []
  })
}

/** Containers keep `~/.craft-agent`: existing volumes are mounted there (see CRAFT_CONFIG_DIR below). */
const KEEP_DATA_FOLDER = new Set(['Dockerfile.server', 'scripts/build-server.ts'])

/** Point text at the fork's data folder. Leaves `com.lukilabs.craft-agent` and `.craft-agent-1` alone. */
export function renameDataFolder(text: string, brand: Brand): string {
  return text.replace(/(?<!\w)\.craft-agent(?![\w-])/g, brand.dataFolder)
}

/** The scheme in links (`craftagents://`), comparisons (`'craftagents:'`) and as a string of its own. */
export function renameUrlScheme(text: string, brand: Brand): string {
  return text.replace(/(?<![\w/])craftagents(?=:|')/g, brand.urlScheme)
}

/** Rename Craft Agent(s) in text, leaving lines that reference Craft's sites alone. */
export function renameText(text: string, brand: Brand): string {
  return text
    .split('\n')
    .map(line => KEEP_LINE.test(line) ? line : line
      .replace(/Craft Agents\b/g, brand.name)
      .replace(/Craft Agent\b/g, brand.agentName)
      .replace(/Craft-Agents-/g, `${brand.artifactPrefix}-`))
    .join('\n')
}

/** Replace `pattern` in `text`; throw if it matches nothing and `done` (the branded form) is absent. */
function rule(file: string, text: string, pattern: RegExp, replacement: string, done: RegExp | string = replacement): string {
  if (pattern.test(text)) return text.replace(pattern, replacement)
  const applied = typeof done === 'string' ? text.includes(done) : done.test(text)
  if (!applied) throw new Error(`${file}: pattern ${pattern} not found — upstream changed, update scripts/apply-branding.ts`)
  return text
}

function svgParts(svg: string, asset: string): { viewBox: string; d: string } {
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1]
  const d = svg.match(/ d="([^"]+)"/)?.[1]
  if (!viewBox || !d) throw new Error(`branding/assets/${asset}: expected a viewBox and one path`)
  return { viewBox, d }
}

function brandBuilderConfig(file: string, text: string, brand: Brand, releaseVersion?: string): string {
  text = rule(file, text, /^appId: .+$/m, `appId: ${brand.appId}`)
  text = rule(file, text, /^productName: .+$/m, `productName: ${brand.name}`)
  text = rule(file, text, /^copyright: .+$/m, `copyright: ${brand.copyright}`)
  text = rule(file, text, /^(\s+)maintainer: .+$/m, `$1maintainer: "${brand.author}"`, `maintainer: "${brand.author}"`)
  // The app must never download the official Craft Agents release. Only a release updates itself,
  // from this fork's GitHub releases; other builds have no version to compare and get no feed.
  // `channel` is set because electron-builder would otherwise name it "mod" after the version.
  const feed = releaseVersion
    ? `publish:\n  provider: generic\n  url: ${brand.homepage}/releases/latest/download\n  channel: latest\n`
    : 'publish: null\n'
  text = rule(file, text, /^publish:(?: null\n|\n(?:[ \t]+.*\n)+)/m, feed)
  // Assets.car is removed, so macOS uses icon.icns instead of looking for "AppIcon" in it.
  return text.replace(/^[ \t]*CFBundleIconName: AppIcon\n/m, '')
}

function brandPackageJson(file: string, text: string, brand: Brand): string {
  const pkg = JSON.parse(text)
  for (const key of ['author', 'homepage']) {
    if (!(key in pkg)) throw new Error(`${file}: "${key}" not found — upstream changed, update scripts/apply-branding.ts`)
  }
  pkg.author = { name: brand.author }
  pkg.homepage = brand.homepage
  return JSON.stringify(pkg, null, 2) + '\n'
}

function setVersion(file: string, text: string, version: string): string {
  return rule(file, text, /"version": "[^"]*"/, `"version": "${version}"`)
}

function brandLogo(file: string, text: string, svg: { viewBox: string; d: string }): string {
  for (const attr of ['viewBox', 'd']) {
    const count = text.match(new RegExp(`\\s${attr}="[^"]*"`, 'g'))?.length ?? 0
    if (count !== 1) throw new Error(`${file}: expected one ${attr}= attribute, found ${count} — update scripts/apply-branding.ts`)
  }
  return text
    .replace(/(\s)viewBox="[^"]*"/, `$1viewBox="${svg.viewBox}"`)
    .replace(/(\s)d="[^"]*"/, `$1d="${svg.d}"`)
}

/** The wordmark as block characters, for the sign-in result page. Reads the runs gridPath() writes. */
function textLogo(svg: { viewBox: string; d: string }): string[] {
  const [, , width, height] = svg.viewBox.split(' ').map(Number)
  const grid = Array.from({ length: height }, () => Array<string>(width).fill('  '))
  for (const [, x, y, w] of svg.d.matchAll(/M(\d+),(\d+)h(\d+)/g)) grid[+y].fill('██', +x, +x + +w)
  return grid.map(row => row.join(''))
}

/** Only the edits that turn off uploads to Craft's servers, for a build that keeps the Craft name. */
export function planSharingOff(root: string): BrandingPlan {
  const texts = new Map<string, string>()
  for (const { file, pattern, replacement, done } of SHARING_RULES) {
    texts.set(file, rule(file, texts.get(file) ?? readFileSync(join(root, file), 'utf8'), pattern, replacement, done))
  }
  return { writes: new Map([...texts].filter(([rel, text]) => text !== readFileSync(join(root, rel), 'utf8'))), deletes: [] }
}

/**
 * Work out every change without touching the disk. `read` returns a repo-relative file's
 * text (or null if missing); tests pass their own to check idempotency. `scan` lists the files
 * a glob matches; tests pass Windows-style paths through it.
 */
export function planBranding(
  root: string,
  brand: Brand,
  read: (rel: string) => string | null = rel => {
    const p = join(root, rel)
    return existsSync(p) ? readFileSync(p, 'utf8') : null
  },
  scan: (pattern: string) => Iterable<string> = pattern => new Glob(pattern).scanSync({ cwd: root }),
  releaseVersion?: string,
): BrandingPlan {
  const releases = parseChangelog(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'))
  if (!releases[0]?.notes) throw new Error('CHANGELOG.md: the newest "## <x.y.z>" section is missing or empty')
  // `-dev` marks a trial build of a version that is not out yet
  if (releaseVersion && releaseVersion.replace(/-dev$/, '') !== releases[0].version) {
    throw new Error(`Release version ${releaseVersion} does not match CHANGELOG.md (newest section: ${releases[0].version})`)
  }
  const version = releaseVersion ?? releases[0].version

  const texts = new Map<string, string>()
  const get = (rel: string): string => {
    if (texts.has(rel)) return texts.get(rel)!
    const text = read(rel)
    if (text === null) throw new Error(`${rel} not found — upstream changed, update scripts/apply-branding.ts`)
    return text
  }
  const set = (rel: string, text: string) => texts.set(rel, text)

  for (const pattern of RENAME_GLOBS) {
    // Glob yields `\` paths on Windows; the rules below key files by `/` paths, so a file kept
    // under both would be written twice and the last write would drop the rename.
    for (const rel of [...scan(pattern)].map(path => path.replaceAll('\\', '/'))) {
      if (RENAME_SKIP_PATH.test(rel)) continue
      let text = get(rel)
      // Some languages put endings right after the name ("Craft Agentsből"), where \b does not match
      if (rel.startsWith('packages/shared/src/i18n/locales/')) {
        text = text.replace(/Craft Agents(?=\p{L})/gu, brand.name).replace(/Craft Agent(?=(?!s)\p{L})/gu, brand.agentName)
      }
      text = renameUrlScheme(renameText(text, brand), brand)
      set(rel, KEEP_DATA_FOLDER.has(rel) ? text : renameDataFolder(text, brand))
    }
  }

  const builder = 'apps/electron/electron-builder.yml'
  set(builder, brandBuilderConfig(builder, get(builder), brand, releaseVersion))

  const pkg = 'apps/electron/package.json'
  set(pkg, rule(pkg, brandPackageJson(pkg, get(pkg), brand), /"description": "[^"]*"/, `"description": "${brand.description}"`))
  set(pkg, setVersion(pkg, get(pkg), version))

  const serverPkg = 'packages/server/package.json'
  set(serverPkg, setVersion(serverPkg, brandPackageJson(serverPkg, get(serverPkg), brand), version))

  // The server package copies only the resource folders it names
  const buildServer = 'scripts/build-server.ts'
  set(buildServer, rule(buildServer, get(buildServer), /'tool-icons', 'pi-agent-server'\]/, "'tool-icons', 'pi-agent-server', 'legal', 'release-notes']"))

  // The first import of each program: config/paths.ts settles the data folder as soon as it is loaded
  for (const [rel, first, up] of [
    ['apps/electron/src/main/index.ts', "import { loadShellEnv } from './shell-env'\n", '../../../../packages/shared/src'],
    ['packages/server/src/index.ts', "import { join } from 'node:path'\n", '../../shared/src'],
  ] as const) {
    const adopt = `import '${up}/sonjj/data-folder/adopt.ts'\n`
    if (get(rel).includes(adopt)) continue
    const before = get(rel).split(first)
    if (before.length !== 2 || /^import /m.test(before[0]!)) throw new Error(`${rel}: ${first.trim()} is not the first import — upstream changed, update scripts/apply-branding.ts`)
    set(rel, before.join(adopt + first))
  }

  // Text the agent reads names the folder in use: with CRAFT_CONFIG_DIR (servers, Docker) that is another one
  const shownFolder = `~/${brand.dataFolder}/`
  const folderInUse = `(process.env.CRAFT_CONFIG_DIR?.trim() || '~/${brand.dataFolder}')`
  const docs = 'packages/shared/src/docs/index.ts'
  set(docs, rule(docs, get(docs), /APP_ROOT = '[^']*';/, `APP_ROOT = ${folderInUse};`))
  for (const rel of [
    'packages/shared/src/prompts/system.ts',
    'packages/shared/src/config/validators.ts',
    'packages/session-tools-core/src/tool-defs.ts',
    'packages/session-tools-core/src/handlers/mermaid-validate.ts',
  ]) {
    let found = 0
    set(rel, get(rel).split('\n').map(line => {
      const at = line.indexOf(shownFolder)
      if (at === -1 || /^\s*(\/\/|\*|\/\*)/.test(line)) return line
      found++
      // In a template when one is open on this line, or when no string starts on it (a multi-line template)
      const before = line.slice(0, at)
      const inTemplate = before.split('`').length % 2 === 0 || !before.includes("'")
      return line.replace(shownFolder, () => !inTemplate ? `' + ${folderInUse} + '/` : `\${${folderInUse}}/`)
    }).join('\n'))
    if (!found && !get(rel).includes(folderInUse)) throw new Error(`${rel}: data folder not mentioned — upstream changed, update scripts/apply-branding.ts`)
  }

  // Paths the agent takes from the interface or a guide are resolved the same way
  const paths = 'packages/shared/src/utils/paths.ts'
  set(paths, rule(paths, get(paths), /^import \{ existsSync \} from 'fs';\n(?!import \{ resolveShownPath)/m,
    `import { existsSync } from 'fs';\nimport { resolveShownPath } from '../sonjj/data-folder/shown-path.ts';\n`, 'import { resolveShownPath }'))
  set(paths, rule(paths, get(paths), /let expanded = inputPath;/, 'let expanded = resolveShownPath(inputPath);'))

  // Checks on config files also know Craft's folder, still in use in Docker and by CRAFT_CONFIG_DIR
  const inPattern = `\\${brand.dataFolder}\\/`
  const eitherFolder = `\\.(?:${brand.dataFolder.slice(1)}|craft-agent)\\/`
  for (const rel of ['packages/shared/src/agent/core/config-validator.ts', 'packages/shared/src/agent/core/path-processor.ts']) {
    if (!get(rel).includes(inPattern) && !get(rel).includes(eitherFolder)) throw new Error(`${rel}: data folder patterns not found — upstream changed, update scripts/apply-branding.ts`)
    set(rel, get(rel).replaceAll(inPattern, eitherFolder))
  }

  // Images set the folder their volume is mounted on
  set(buildServer, rule(buildServer, get(buildServer), /(ENV CRAFT_IS_PACKAGED=true\n)(?!ENV CRAFT_CONFIG_DIR)/,
    '$1ENV CRAFT_CONFIG_DIR=/root/.craft-agent\n', 'ENV CRAFT_CONFIG_DIR=/root/.craft-agent'))
  set('Dockerfile.server', rule('Dockerfile.server', get('Dockerfile.server'), /(USER craftagents\n\n)(?!ENV CRAFT_CONFIG_DIR)/,
    '$1ENV CRAFT_CONFIG_DIR=/home/craftagents/.craft-agent\n', 'ENV CRAFT_CONFIG_DIR=/home/craftagents/.craft-agent'))

  const docker = 'Dockerfile.server'
  set(docker, rule(docker, get(docker), /(image\.source=)"[^"]*"/, `$1"${brand.homepage}"`))

  // The client name sent when fetching web pages, icons and GitHub pull requests
  const webFetch = 'packages/pi-agent-server/src/tools/web-fetch.ts'
  const webFetchAgent = `compatible; ${brand.agentName.replaceAll(' ', '')}/1.0`
  set(webFetch, rule(webFetch, get(webFetch), /compatible; CraftAgent\/1\.0/, webFetchAgent))

  const prWatch = 'packages/server-core/src/services/pr-watch/github-client.ts'
  const prWatchAgent = `USER_AGENT = '${brand.artifactPrefix.toLowerCase()}-pr-watch'`
  set(prWatch, rule(prWatch, get(prWatch), /USER_AGENT = 'craft-agents-pr-watch'/, prWatchAgent))

  // The client name every connected MCP server sees. The OAuth client id 'craft-agent' (auth/oauth.ts)
  // stays: it is only sent where a server does not let the app register, and one may know that id.
  const mcpName = brand.artifactPrefix.toLowerCase()
  const mcpClient = 'packages/shared/src/mcp/client.ts'
  set(mcpClient, rule(mcpClient, get(mcpClient), /name: 'craft-agent',/, `name: '${mcpName}',`))
  const mcpValidation = 'packages/shared/src/mcp/validation.ts'
  set(mcpValidation, rule(mcpValidation, get(mcpValidation), /name: 'craft-agent-validator'/, `name: '${mcpName}-validator'`))

  const icon = 'packages/shared/src/utils/icon.ts'
  const iconAgent = `'User-Agent': '${brand.agentName.replaceAll(' ', '-')}/1.0'`
  set(icon, rule(icon, get(icon), /'User-Agent': 'Craft-Agent\/1\.0'/, iconAgent))

  const prompt = 'packages/shared/src/prompts/system.ts'
  set(prompt, rule(prompt, get(prompt), /Co-Authored-By: Craft Agent <agents-noreply@craft\.do>/, `Co-Authored-By: ${brand.coAuthor}`))

  for (const rel of [...texts.keys()].filter(path => path.startsWith('packages/shared/src/i18n/locales/'))) {
    set(rel, get(rel).split('\n')
      .map(line => SHORT_NAME_KEYS.test(line) ? line.replace(/(: ".*)\bCraft(?![a-z])/, `$1${brand.name}`) : line)
      .join('\n'))
  }

  const crafty = 'apps/electron/src/renderer/crafty/CraftyApp.tsx'
  set(crafty, rule(crafty, get(crafty), /"Open in Craft"/, `"Open in ${brand.name}"`))

  for (const rel of ['packages/shared/src/agent/errors.ts', 'packages/shared/src/agent/diagnostics.ts']) {
    set(rel, rule(rel, get(rel), /Cannot connect to the Craft MCP server/g, 'Cannot connect to the MCP server'))
  }

  // "Craft Page" is what the app calls its own pages in the feedback it sends to the agent
  for (const rel of ['apps/electron/src/shared/page-design.ts', 'apps/electron/resources/docs/pages.md']) {
    set(rel, rule(rel, get(rel), /Update the Craft Page "/, 'Update the page "'))
  }

  // Themes keep their file names: a chosen theme is saved by file name
  const blueTheme = 'apps/electron/resources/themes/craft.json'
  const blueDescription = 'Cool neutrals with a classic blue'
  set(blueTheme, rule(blueTheme, get(blueTheme), /"name": "Craft"/, '"name": "Classic Blue"'))
  set(blueTheme, rule(blueTheme, get(blueTheme), /"The Craft Docs palette with Craft blue"/, `"${blueDescription}"`))
  const defaultTheme = 'apps/electron/resources/themes/default.json'
  set(defaultTheme, rule(defaultTheme, get(defaultTheme), /Cool neutrals from the Craft app with/, 'Cool neutrals with'))
  // The app never overwrites themes already in the data folder, so copies made earlier keep Craft's
  // names: show the new ones, without touching the files (they may hold the user's own colors).
  const storage = 'packages/shared/src/config/storage.ts'
  const newNames = JSON.stringify({
    craft: { name: 'Classic Blue', description: blueDescription },
    default: { name: brand.name, description: JSON.parse(get(defaultTheme)).description },
  })
  set(storage, rule(storage, get(storage),
    /(const path = join\(themesDir, file\);\n      try \{\n        const theme = readJsonFileSync<ThemeFile>\(path\);\n)(?!        if \(\/\^Craft)/,
    `$1        if (/^Craft\\b/.test(theme.name ?? '')) Object.assign(theme, (${newNames} as Record<string, Partial<ThemeFile>>)[id]);\n`,
    '(/^Craft\\b/.test(theme.name'))

  const callback = 'packages/shared/src/auth/callback-page.ts'
  set(callback, rule(callback, get(callback), /<title>Craft - /, `<title>${brand.name} - `))

  const logo = 'packages/shared/src/branding.ts'
  const wordmark = svgParts(readFileSync(join(root, 'branding/assets/logo.svg'), 'utf8'), 'logo.svg')
  set(logo, rule(logo, get(logo), /(export const CRAFT_LOGO = \[\n)[\s\S]*?(\] as const;)/,
    `$1${textLogo(wordmark).map(row => `  '${row}',\n`).join('')}$2`))

  for (const { file, pattern, replacement, done } of SHARING_RULES) {
    set(file, rule(file, get(file), pattern, replacement, done))
  }

  for (const [rel, asset] of LOGO_COMPONENTS) {
    const svg = svgParts(readFileSync(join(root, 'branding/assets', asset), 'utf8'), asset)
    set(rel, brandLogo(rel, get(rel), svg))
  }

  const writes = new Map<string, string | Buffer>()
  for (const [rel, text] of texts) {
    if (text !== read(rel)) writes.set(rel, text)
  }
  for (const [asset, rel] of ASSET_COPIES) {
    if (!existsSync(join(root, rel))) throw new Error(`${rel} not found — upstream moved its icons, update scripts/apply-branding.ts`)
    const data = readFileSync(join(root, 'branding/assets', asset))
    if (!data.equals(readFileSync(join(root, rel)))) writes.set(rel, data)
  }

  for (const [source, rel] of LEGAL_FILES) {
    const text = readFileSync(join(root, source), 'utf8')
    if (text !== read(rel)) writes.set(rel, text)
  }

  // What's New lists the fork's releases instead of Craft's. The app only reads x.y.z.md, so a beta
  // takes the name of the version it leads to, until that version has a section of its own.
  const notes = new Map<string, string>()
  for (const release of releases) {
    const rel = `${RELEASE_NOTES_DIR}/${release.version.replace(/-.*$/, '')}.md`
    if (!notes.has(rel)) notes.set(rel, `# ${brand.name} ${release.version}\n\n${release.notes}\n`)
  }
  for (const [rel, text] of notes) {
    if (text !== read(rel)) writes.set(rel, text)
  }
  const craftNotes = [...new Glob(`${RELEASE_NOTES_DIR}/*.md`).scanSync({ cwd: root })]
    .map(path => path.replaceAll('\\', '/')).filter(rel => !notes.has(rel)).sort()

  return { writes, deletes: [...DELETES.filter(rel => existsSync(join(root, rel))), ...craftNotes] }
}

export function applyPlan(root: string, plan: BrandingPlan): void {
  for (const [rel, content] of plan.writes) {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), content)
  }
  for (const rel of plan.deletes) rmSync(join(root, rel), { recursive: true, force: true })
}

/** The build copies resources over the last build's without clearing them: Craft's notes and artwork would stay. */
export function clearBuiltResources(root: string): void {
  for (const rel of [RELEASE_NOTES_DIR, ...DELETES]) {
    rmSync(join(root, rel.replace('apps/electron/resources/', 'apps/electron/dist/resources/')), { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const root = join(import.meta.dir, '..')
  const dryRun = process.argv.includes('--dry-run')
  const onlySharing = process.argv.includes('--only-sharing')
  const versionFlag = process.argv.indexOf('--release-version')
  const releaseVersion = versionFlag === -1 ? undefined : process.argv[versionFlag + 1]
  if (versionFlag !== -1 && (!releaseVersion || onlySharing)) {
    throw new Error('--release-version needs a version, and does not go with --only-sharing')
  }
  const brand = loadBrand(root)
  const plan = onlySharing ? planSharingOff(root) : planBranding(root, brand, undefined, undefined, releaseVersion)

  for (const rel of plan.writes.keys()) console.log(`  ${existsSync(join(root, rel)) ? 'update' : 'create'}  ${rel}`)
  for (const rel of plan.deletes) console.log(`  delete  ${rel}`)
  if (!dryRun) {
    applyPlan(root, plan)
    if (!onlySharing) clearBuiltResources(root)
  }
  console.log(`${dryRun ? 'Would apply' : 'Applied'} ${onlySharing ? 'sharing-off edits' : `"${brand.name}" branding`}: ${plan.writes.size} files updated, ${plan.deletes.length} removed.`)
}
