import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Runs update.sh on a small stand-in server, with releases served from this process.
const SCRIPT = join(import.meta.dir, 'update.sh')
const supported = ['darwin/arm64', 'linux/x64'].includes(`${process.platform}/${process.arch}`)
const ASSET = `Sonjj-Agents-server-${process.platform}-${process.arch}.tar.gz`
const STARTS = `exec "${process.execPath}" -e 'Bun.serve({ port: Number(process.env.CRAFT_RPC_PORT), fetch: () => new Response("ok") })'`

let root: string
let app: string
let releases: ReturnType<typeof Bun.serve>
let latest = 'v1.1.0'
let checkPort: number

function write(path: string, text: string, mode?: number) {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
  if (mode) chmodSync(path, mode)
}

function unpacked(dir: string, version: string, start = STARTS) {
  write(join(dir, 'packages/server/package.json'), JSON.stringify({ name: 's', version }, null, 2))
  write(join(dir, 'start.sh'), `#!/bin/sh\n${start}\n`, 0o755)
  write(join(dir, 'update.sh'), readFileSync(SCRIPT, 'utf-8'), 0o755)
  write(join(dir, 'docker-compose.yml'), `package ${version}\n`)
}

function release(version: string, start?: string, checksum?: string) {
  const dir = join(root, 'releases', `v${version}`)
  unpacked(join(dir, 'files'), version, start)
  Bun.spawnSync(['tar', '-czf', join(dir, ASSET), '-C', join(dir, 'files'), '.'])
  const hash = new Bun.CryptoHasher('sha256').update(readFileSync(join(dir, ASSET))).digest('hex')
  writeFileSync(join(dir, 'SHA256SUMS.txt'), `${checksum ?? hash}  ${ASSET}\n`)
}

async function update(args: string[] = [], env: Record<string, string> = {}) {
  const run = Bun.spawn([join(app, 'update.sh'), ...args], {
    env: {
      ...process.env, SONJJ_UPDATE_REPO: `http://127.0.0.1:${releases.port}`,
      SONJJ_UPDATE_CHECK_PORT: String(checkPort), ...env,
    },
    stdout: 'pipe', stderr: 'pipe',
  })
  const [out, err] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text()])
  return { code: await run.exited, text: out + err }
}

const installed = () => JSON.parse(readFileSync(join(app, 'packages/server/package.json'), 'utf-8')).version

describe.if(supported)('update.sh', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'server-update-'))
    app = join(root, 'my server')    // a space, as people have them
    latest = 'v1.1.0'
    unpacked(app, '1.0.0')
    write(join(app, '.env'), 'CRAFT_SERVER_TOKEN=mine\n')
    write(join(app, 'docker-compose.yml'), 'my settings\n')
    const spare = Bun.serve({ port: 0, fetch: () => new Response() })
    checkPort = spare.port!
    spare.stop(true)
    releases = Bun.serve({
      port: 0,
      fetch(req) {
        const { pathname, origin } = new URL(req.url)
        if (pathname === '/releases/latest') return Response.redirect(`${origin}/releases/tag/${latest}`)
        if (pathname.startsWith('/releases/tag/')) return new Response('')
        return new Response(Bun.file(join(root, pathname.replace('/download', ''))))
      },
    })
  })
  afterEach(() => {
    releases.stop(true)
    rmSync(root, { recursive: true, force: true })
  })

  test('installs the latest release, keeps settings, and goes back', async () => {
    release('1.1.0')
    const result = await update()
    expect(result.text).toContain('Installed 1.1.0')
    expect(result.code).toBe(0)
    expect(installed()).toBe('1.1.0')
    expect(readFileSync(join(app, '.env'), 'utf-8')).toBe('CRAFT_SERVER_TOKEN=mine\n')
    expect(readFileSync(join(app, 'docker-compose.yml'), 'utf-8')).toBe('my settings\n')
    expect(existsSync(join(app, '.update'))).toBe(false)

    expect((await update()).text).toContain('Nothing to update')
    expect((await update(['--rollback'])).code).toBe(0)
    expect(installed()).toBe('1.0.0')
    expect((await update(['--rollback'])).code).toBe(0)
    expect(installed()).toBe('1.1.0')
  }, 30_000)

  test('--check changes nothing', async () => {
    release('1.1.0')
    expect((await update(['--check'])).text).toContain('Installed: 1.0.0. Release: 1.1.0.')
    expect(installed()).toBe('1.0.0')
  })

  test('leaves the server alone when the new version does not start', async () => {
    release('1.1.0', 'echo missing package >&2; exit 1')
    const result = await update()
    expect(result.code).toBe(1)
    expect(result.text).toContain('missing package')
    expect(installed()).toBe('1.0.0')
    expect(existsSync(join(app, '.previous'))).toBe(false)
  })

  test('refuses a download with the wrong checksum', async () => {
    release('1.1.0', undefined, '0'.repeat(64))
    const result = await update()
    expect(result.code).toBe(1)
    expect(result.text).toContain('checksum')
    expect(installed()).toBe('1.0.0')
  })

  test('does not go to an older version unless asked for it', async () => {
    release('1.1.0')
    for (const version of ['1.2.0-beta.1', '1.10.0']) {
      unpacked(app, version)
      const result = await update()
      expect(result.code).toBe(0)
      expect(result.text).toContain('newer than the latest release')
      expect(installed()).toBe(version)
    }
    expect((await update(['v1.1.0'])).text).toContain('Installed 1.1.0')
    expect(installed()).toBe('1.1.0')
  }, 30_000)

  test('goes from a beta to its final version', async () => {
    release('1.1.0')
    unpacked(app, '1.1.0-beta.2')
    expect((await update()).text).toContain('Installed 1.1.0')
  }, 30_000)

  // A stand-in mv that fails once, on the move that starts with this path
  const failingMove = (from: string) => {
    write(join(root, 'bin/mv'), `#!/bin/bash
if [ "$1" = "${from}" ] && [ ! -e "${root}/failed" ]; then touch "${root}/failed"; exit 1; fi
exec /bin/mv "$@"
`, 0o755)
    return { PATH: `${join(root, 'bin')}:${process.env.PATH}` }
  }

  test.each(['packages', '.update/new/packages', '.update/new/start.sh', '.previous', '.update/old'])(
    'keeps both versions when an update stops at %s', async (from) => {
      release('1.1.0')
      unpacked(join(app, '.previous'), '0.9.0')
      const result = await update([], failingMove(from))
      expect(existsSync(join(root, 'failed'))).toBe(true)
      expect(result.code).toBe(1)
      expect(installed()).toBe('1.0.0')
      expect(existsSync(join(app, 'start.sh'))).toBe(true)
      expect(existsSync(join(app, '.update'))).toBe(false)
      expect((await update(['--rollback'])).text).toContain('Installed 0.9.0')
    }, 30_000)

  test.each(['.previous', 'packages', '.update/back/packages', '.update/old'])(
    'keeps both versions when a rollback stops at %s', async (from) => {
      unpacked(join(app, '.previous'), '0.9.0')
      const result = await update(['--rollback'], failingMove(from))
      expect(existsSync(join(root, 'failed'))).toBe(true)
      expect(result.code).toBe(1)
      expect(installed()).toBe('1.0.0')
      expect((await update(['--rollback'])).text).toContain('Installed 0.9.0')
      expect(installed()).toBe('0.9.0')
    })

  test('does not clear away the files of an update that was killed', async () => {
    write(join(app, '.update/old/start.sh'), 'the old version\n')
    const result = await update(['--rollback'])
    expect(result.code).toBe(1)
    expect(result.text).toContain('.update/old')
    expect(existsSync(join(app, '.update/old/start.sh'))).toBe(true)
  })

  // A stand-in systemctl: the service keeps one pid while the installed version is not in BROKEN
  const withService = () => {
    write(join(root, 'bin/systemctl'), `#!/bin/bash
cd "${app}"
version="$(sed -n 's/.*"version": "\\(.*\\)".*/\\1/p' packages/server/package.json)"
case "$1" in
  cat) echo "ExecStart=${app}/bin/craft-server" ;;
  restart) echo "restart $version" >> "${root}/calls" ;;
  show) if [ "$version" = "$BROKEN" ]; then echo $RANDOM$RANDOM; else echo 42; fi ;;
esac
`, 0o755)
    return { PATH: `${join(root, 'bin')}:${process.env.PATH}`, SONJJ_UPDATE_SETTLE: '0' }
  }

  test('restarts the systemd service', async () => {
    release('1.1.0')
    const result = await update([], { ...withService(), SONJJ_UPDATE_ANY_USER: '1' })
    expect(result.text).toContain('Now running 1.1.0')
    expect(readFileSync(join(root, 'calls'), 'utf-8')).toBe('restart 1.1.0\n')
  }, 30_000)

  test('puts the old version back when the service keeps crashing', async () => {
    release('1.1.0')
    const result = await update([], { ...withService(), SONJJ_UPDATE_ANY_USER: '1', BROKEN: '1.1.0' })
    expect(result.code).toBe(1)
    expect(result.text).toContain('1.0.0 is back')
    expect(installed()).toBe('1.0.0')
    expect(readFileSync(join(root, 'calls'), 'utf-8')).toBe('restart 1.1.0\nrestart 1.0.0\n')
  }, 30_000)

  test.if(process.getuid?.() !== 0)('asks for sudo when the service runs from the folder', async () => {
    release('1.1.0')
    const result = await update([], withService())
    expect(result.text).toContain('sudo ./update.sh')
    expect(installed()).toBe('1.0.0')
  })
})
