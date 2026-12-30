/**
 * Runs the branding plan against this checkout (read-only) so an upstream change that
 * breaks a rule shows up here, not in the release build.
 */
import { describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { Glob } from 'bun'
import { UPDATE_FEED_URL } from '../../apps/electron/src/main/update-feed'
import { DATA_FOLDER } from '../../packages/shared/src/sonjj/data-folder'
import { clearBuiltResources, loadBrand, parseChangelog, planBranding, planSharingOff, renameText } from '../apply-branding'

const root = join(import.meta.dir, '../..')
const brand = loadBrand(root)
const plan = planBranding(root, brand)

function text(rel: string): string {
  const content = plan.writes.get(rel)
  if (typeof content !== 'string') throw new Error(`${rel} is not a planned text write`)
  return content
}

describe('apply-branding', () => {
  it('renames the product but keeps references to Craft sites', () => {
    expect(renameText('Welcome to Craft Agents', brand)).toBe(`Welcome to ${brand.name}`)
    expect(renameText('Help Craft Agent personalize responses', brand)).toBe(`Help ${brand.agentName} personalize responses`)
    expect(renameText('DMG_NAME="Craft-Agents-${ARCH}.dmg"', brand)).toBe(`DMG_NAME="${brand.artifactPrefix}-\${ARCH}.dmg"`)
    expect(renameText('Feed them through PiEventAdapter to convert to Craft AgentEvents.', brand)).toContain('Craft AgentEvents')
    const docs = 'The Craft Agents docs live at https://thecraftagents.com/docs'
    expect(renameText(docs, brand)).toBe(docs)
  })

  it('brands the packaging config and drops the Craft update feed', () => {
    const yml = text('apps/electron/electron-builder.yml')
    expect(yml).toContain(`appId: ${brand.appId}`)
    expect(yml).toContain(`productName: ${brand.name}`)
    expect(yml).toContain(`copyright: ${brand.copyright}`)
    expect(yml).toMatch(/^publish: null$/m)
    expect(yml).toContain(`artifactName: "${brand.artifactPrefix}-\${arch}.dmg"`)
    expect(yml).not.toContain('thecraftagents.com/electron')
    expect(yml).not.toContain('craft.do')
    expect(yml).not.toContain('CFBundleIconName')
  })

  it('lets a release, and only a release, update itself from the fork', () => {
    const { version } = parseChangelog(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'))[0]!
    expect(JSON.parse(text('apps/electron/package.json')).version).toBe(version)
    expect(JSON.parse(text('packages/server/package.json')).version).toBe(version)
    const release = planBranding(root, brand, undefined, undefined, version)
    const yml = String(release.writes.get('apps/electron/electron-builder.yml'))
    // The address the app accepts (update-feed.ts) is the one the build writes
    expect(yml).toContain(`publish:\n  provider: generic\n  url: ${UPDATE_FEED_URL}\n  channel: latest\n`)
    expect(yml).not.toContain('thecraftagents.com/electron')
    expect(JSON.parse(String(release.writes.get('apps/electron/package.json'))).version).toBe(version)

    const again = planBranding(root, brand, rel => {
      const planned = release.writes.get(rel)
      return typeof planned === 'string' ? planned : readFileSync(join(root, rel), 'utf8')
    }, undefined, version)
    expect([...again.writes].filter(([, content]) => typeof content === 'string')).toEqual([])

    expect(() => planBranding(root, brand, undefined, undefined, '0.0.1')).toThrow('does not match')
    const trial = planBranding(root, brand, undefined, undefined, `${version}-dev`)
    expect(JSON.parse(String(trial.writes.get('apps/electron/package.json'))).version).toBe(`${version}-dev`)
  })

  it('reads its own releases from the changelog', () => {
    expect(parseChangelog('# Changelog\n\nIntro\n\n## 1.1.0-beta.1\n\n- New\n\n### Fixes\n\n- One\n\n## 1.0.0\n\nFirst\n\n## 0.16.4-mod.1\n\nOld\n'))
      .toEqual([{ version: '1.1.0-beta.1', notes: '- New\n\n### Fixes\n\n- One' }, { version: '1.0.0', notes: 'First' }])
  })

  it("shows its own releases in What's New, not Craft's", () => {
    const dir = 'apps/electron/resources/release-notes'
    const [latest] = parseChangelog(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'))
    expect(text(`${dir}/${latest!.version.replace(/-.*$/, '')}.md`)).toContain(latest!.notes)
    const kept = [...new Glob(`${dir}/*.md`).scanSync({ cwd: root })].map(rel => rel.replaceAll('\\', '/'))
      .filter(rel => !plan.deletes.includes(rel) && !plan.writes.has(rel))
    expect(kept).toEqual([])
  })

  it('ships the license and notices', () => {
    expect(text('apps/electron/resources/legal/LICENSE.txt')).toBe(readFileSync(join(root, 'LICENSE'), 'utf8'))
    expect(text('apps/electron/resources/legal/NOTICE.txt')).toContain('Craft Docs Ltd.')
    expect(text('scripts/build-server.ts')).toContain("'legal', 'release-notes']")
  })

  it('sets the app identity electron-builder reads from package.json', () => {
    const pkg = JSON.parse(text('apps/electron/package.json'))
    expect(pkg.author).toEqual({ name: brand.author })
    expect(pkg.homepage).toBe(brand.homepage)
    expect(pkg.description).toBe(brand.description)
  })

  it('brands the server package, the Docker image and the CLI help', () => {
    const pkg = JSON.parse(text('packages/server/package.json'))
    expect(pkg.author).toEqual({ name: brand.author })
    expect(pkg.homepage).toBe(brand.homepage)
    expect(pkg.description).toContain(brand.agentName)
    expect(text('scripts/build-server.ts')).toContain(`Description=${brand.agentName} Server`)
    expect(text('Dockerfile.server')).toContain(`image.source="${brand.homepage}"`)
    expect(text('Dockerfile.server')).toContain(`image.description="${brand.name} Server`)
    expect(text('apps/cli/src/index.ts')).toContain(`craft-cli — Terminal client for ${brand.agentName} server`)
  })

  it('fetches web pages, icons and pull requests under its own client name', () => {
    expect(text('packages/pi-agent-server/src/tools/web-fetch.ts')).toContain('(compatible; SonjjAgent/1.0)')
    expect(text('packages/shared/src/utils/icon.ts')).toContain("'User-Agent': 'Sonjj-Agent/1.0'")
    expect(text('packages/server-core/src/services/pr-watch/github-client.ts')).toContain("USER_AGENT = 'sonjj-agents-pr-watch'")
  })

  it('introduces itself to MCP servers by its own name', () => {
    expect(text('packages/shared/src/mcp/client.ts')).toContain("name: 'sonjj-agents',")
    expect(text('packages/shared/src/mcp/validation.ts')).toContain("name: 'sonjj-agents-validator'")
  })

  it('leaves Craft out of themes, page feedback and MCP errors', () => {
    expect(JSON.parse(text('apps/electron/resources/themes/craft.json')).name).toBe('Classic Blue')
    for (const rel of [
      'apps/electron/resources/themes/craft.json',
      'apps/electron/resources/themes/default.json',
      'apps/electron/src/shared/page-design.ts',
      'apps/electron/resources/docs/pages.md',
      'packages/shared/src/agent/errors.ts',
      'packages/shared/src/agent/diagnostics.ts',
    ]) expect(text(rel)).not.toMatch(/Craft (Page|MCP|Docs|app|blue)|"Craft"/)
  })

  it('shows the new theme names for copies already in the data folder', () => {
    const line = text('packages/shared/src/config/storage.ts').split('\n').find(l => l.includes('Object.assign(theme'))!
    const show = new Function('theme', 'id', `${line.replace(/ as Record<.*>>\)\[id\]/, ')[id]')}; return theme.name`)
    expect(show({ name: 'Craft' }, 'craft')).toBe('Classic Blue')
    expect(show({ name: 'Craft Agents' }, 'default')).toBe(brand.name)
    expect(show({ name: 'Mine' }, 'craft')).toBe('Mine')
    expect(show({ name: 'Craft of mine' }, 'custom')).toBe('Craft of mine')
  })

  it("clears Craft's artwork and notes left by an earlier build", () => {
    const dir = mkdtempSync(join(tmpdir(), 'branding-'))
    const built = (rel: string) => join(dir, 'apps/electron/dist/resources', rel)
    try {
      for (const rel of ['craft-logos/logo.png', 'release-notes/0.1.0.md', 'Assets.car', 'themes/default.json']) {
        mkdirSync(dirname(built(rel)), { recursive: true })
        writeFileSync(built(rel), '')
      }
      clearBuiltResources(dir)
      for (const rel of ['craft-logos', 'release-notes', 'Assets.car']) expect(existsSync(built(rel))).toBe(false)
      expect(existsSync(built('themes/default.json'))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps build scripts in step with the new artifact and bundle names', () => {
    expect(text('apps/electron/scripts/build-dmg.sh')).toContain(`DMG_NAME="${brand.artifactPrefix}-\${ARCH}.dmg"`)
    expect(text('apps/electron/scripts/build-linux.sh')).toContain(`APPIMAGE_NAME="${brand.artifactPrefix}-\${ARCH}.AppImage"`)
    expect(text('apps/electron/scripts/afterPack.cjs')).toContain(`'${brand.name}.app'`)
    expect(text('scripts/build/darwin.ts')).toContain(`'${brand.name}.app'`)
  })

  it('leaves no Craft Agent(s) name in shipped text except credits and links to Craft sites', () => {
    for (const [rel, content] of plan.writes) {
      if (typeof content !== 'string') continue
      if (/\/resources\/(legal|release-notes)\//.test(rel)) continue // credits
      for (const line of content.split('\n')) {
        if (/thecraftagents\.com|craft\.do|(Based on|fork of) Craft Agents/.test(line)) continue
        expect(`${rel}: ${line}`).not.toMatch(/Craft Agents?(?!Events)/)
      }
    }
  })

  it('uses its own data folder and links everywhere', () => {
    expect(brand.dataFolder).toBe(DATA_FOLDER)
    expect(text('packages/shared/src/config/paths.ts')).toContain(`DEFAULT_CONFIG_DIR_NAME = '${brand.dataFolder}'`)
    expect(text('packages/shared/src/interceptor-common.ts')).toContain(`join(homedir(), '${brand.dataFolder}')`)
    expect(text('packages/shared/src/utils/url-safety.ts')).toContain(`INTERNAL_DEEPLINK_SCHEME = '${brand.urlScheme}:'`)
    expect(text('apps/electron/src/main/index.ts')).toContain(`CRAFT_DEEPLINK_SCHEME || '${brand.urlScheme}'`)
    for (const [rel, content] of plan.writes) {
      if (typeof content !== 'string' || /\/resources\/(legal|release-notes)\//.test(rel)) continue
      for (const line of content.split('\n')) {
        expect(`${rel}: ${line}`).not.toMatch(/(?<![\w/])craftagents(:|')/)
        if (!['Dockerfile.server', 'scripts/build-server.ts'].includes(rel)) expect(`${rel}: ${line}`).not.toMatch(/(?<!\w)\.craft-agent(?![\w-])/)
      }
    }
  })

  it('brings the data over before anything reads the data folder', () => {
    for (const rel of ['apps/electron/src/main/index.ts', 'packages/server/src/index.ts']) {
      const imported = text(rel).match(/^import .*'(.+)'$/m)![1]!
      expect(imported).toEndWith('/sonjj/data-folder/adopt.ts')
      expect(existsSync(join(root, rel, '..', imported))).toBe(true)
    }
  })

  it('sends the agent to the folder in use when CRAFT_CONFIG_DIR sets another one', () => {
    const inUse = `(process.env.CRAFT_CONFIG_DIR?.trim() || '~/${brand.dataFolder}')`
    expect(text('packages/shared/src/docs/index.ts')).toContain(`APP_ROOT = ${inUse};`)
    expect(text('packages/shared/src/prompts/system.ts')).toContain(`local doc in \${${inUse}}/docs/`)
    expect(text('packages/session-tools-core/src/tool-defs.ts')).toContain(`Read ' + ${inUse} + '/docs/pages.md`)
    expect(text('packages/shared/src/config/validators.ts')).toContain(`suggestion: 'See ' + ${inUse} + '/docs/skills.md`)
    expect(text('packages/shared/src/config/validators.ts')).toContain(`in \${${inUse}}/tool-icons/\``)
    expect(text('packages/shared/src/utils/paths.ts')).toContain('let expanded = resolveShownPath(inputPath);')
    expect(text('packages/shared/src/agent/core/config-validator.ts')).toContain('/\\.(?:sonjj-agents|craft-agent)\\/config\\.json$/')
  })

  it('keeps the folder that Docker volumes are mounted on', () => {
    expect(text('scripts/build-server.ts')).toContain('- craft-data:/root/.craft-agent')
    expect(text('scripts/build-server.ts')).toContain('ENV CRAFT_CONFIG_DIR=/root/.craft-agent')
    expect(text('Dockerfile.server')).toContain('ENV CRAFT_CONFIG_DIR=/home/craftagents/.craft-agent')
  })

  it('swaps logos and icons and removes Craft artwork', () => {
    expect(text('apps/electron/src/renderer/components/icons/CraftAgentsSymbol.tsx')).toContain('viewBox="0 0 5 5"')
    expect(text('apps/electron/src/renderer/components/icons/CraftAgentsLogo.tsx')).toContain('viewBox="0 0 29 5"')
    expect(plan.writes.get('apps/electron/resources/icon.icns')).toEqual(readFileSync(join(root, 'branding/assets/icon.icns')))
    expect(plan.writes.get('apps/webui/src/public/favicon.ico')).toEqual(readFileSync(join(root, 'branding/assets/web/favicon.ico')))
    for (const rel of ['apps/electron/resources/Assets.car', 'apps/electron/resources/craft-logos']) {
      if (existsSync(join(root, rel))) expect(plan.deletes).toContain(rel)
    }
  })

  it('replaces the DMG background, the small logos and the sign-in page logo', () => {
    for (const [asset, rel] of [
      ['dmg-background.tiff', 'apps/electron/resources/dmg-background.tiff'],
      ['icon.svg', 'apps/electron/resources/tool-icons/craft-agent.svg'],
      ['icon.svg', 'apps/electron/src/renderer/assets/craft_logo_c.svg'],
    ]) expect(plan.writes.get(rel)).toEqual(readFileSync(join(root, 'branding/assets', asset)))
    // The first row of S, O, N, J, J
    expect(text('packages/shared/src/branding.ts')).toContain(
      "[\n  '  ████████    ██████    ██      ██      ██████      ██████',\n")
    expect(text('packages/shared/src/auth/callback-page.ts')).toContain(`<title>${brand.name} - `)
  })

  it('renames the strings that call the app just "Craft", in every language', () => {
    const locales = [...new Glob('packages/shared/src/i18n/locales/*.json').scanSync({ cwd: root })]
    expect(locales.length).toBeGreaterThan(0)
    for (const rel of locales) {
      const strings = JSON.parse(text(rel))
      for (const key of ['menu.craftMenu', 'onboarding.reauth.expired', 'onboarding.reauth.loginWithCraft']) {
        expect(strings[key]).toContain(brand.name)
        expect(strings[key]).not.toMatch(/Craft/)
      }
      // Craft the documents app is a source you can connect
      expect(strings['hints.reviewGitHubPRs']).toContain('{source:Craft}')
    }
    expect(text('apps/electron/src/renderer/crafty/CraftyApp.tsx')).not.toContain('Open in Craft"')
  })

  it('turns off chat and page uploads to Craft but keeps revoking', () => {
    expect(text('packages/shared/src/feature-flags.ts')).toMatch(/function isPagesSharingEnabled\(\): boolean \{[^}]*return false;/)
    const rpc = text('packages/server-core/src/handlers/rpc/sessions.ts')
    expect(rpc).not.toContain('sessionManager.shareToViewer(')
    expect(rpc).not.toContain('sessionManager.updateShare(')
    expect(rpc).toContain('sessionManager.revokeShare(sessionId)')

    const ui = 'apps/electron/src/renderer/components/app-shell'
    expect(text(`${ui}/SessionMenu.tsx`)).not.toContain('actions.share}')
    expect(text(`${ui}/chat-header/ChatHeader.tsx`)).toContain('{item?.sharedUrl && !compact && <ChatShareMenu')
    for (const file of ['SessionMenuParts.tsx', 'CompactSessionMenu.tsx', 'chat-header/ChatShareMenu.tsx']) {
      expect(text(`${ui}/${file}`)).not.toContain('sessionMenu.updateShare')
      expect(text(`${ui}/${file}`)).toContain('sessionMenu.stopSharing')
    }
  })

  it('can turn off uploads without renaming the app', () => {
    const { writes, deletes } = planSharingOff(root)
    expect(deletes).toEqual([])
    expect(writes.size).toBe(7)
    expect(writes.get('packages/shared/src/feature-flags.ts')).toMatch(/function isPagesSharingEnabled\(\): boolean \{[^}]*return false;/)
    expect(writes.get('packages/server-core/src/handlers/rpc/sessions.ts')).not.toContain('sessionManager.shareToViewer(')
    for (const content of writes.values()) expect(content).not.toContain(brand.agentName)
  })

  it('changes nothing on a second run', () => {
    const second = planBranding(root, brand, rel => {
      const planned = plan.writes.get(rel)
      if (typeof planned === 'string') return planned
      const path = join(root, rel)
      return existsSync(path) ? readFileSync(path, 'utf8') : null
    })
    const textWrites = [...second.writes].filter(([, content]) => typeof content === 'string').map(([rel]) => rel)
    expect(textWrites).toEqual([])
  })

  it('plans the same changes when the file scan returns Windows paths', () => {
    const windows = planBranding(root, brand, undefined, pattern =>
      [...new Glob(pattern).scanSync({ cwd: root })].map(rel => rel.replaceAll('/', '\\')))
    expect(windows).toEqual(plan)
  })
})
