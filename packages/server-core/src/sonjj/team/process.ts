/** Runs the app's own Syncthing. One the user has is never read, changed or stopped. */

import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { Client } from './client'

export interface Running {
  id: string
  client: Client
  stop(): Promise<void>
}

export interface StartOptions {
  binary: string
  home: string
  /** It ended without being asked to */
  onExit?: () => void
}

const FLAGS = ['--no-browser', '--no-restart', '--no-upgrade']
const START_MS = 30_000
const STOP_MS = 10_000

const freePort = () => new Promise<number>((resolve, reject) => {
  const server = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = server.address() as { port: number }
    server.close(() => resolve(port))
  })
})

async function prepare(binary: string, home: string): Promise<void> {
  const files = ['config.xml', 'cert.pem', 'key.pem'].map(name => join(home, name))
  const there = files.filter(existsSync).length
  if (there === files.length) return
  // A new key would make this machine a stranger to everyone it shares with
  if (there > 0) throw new Error(`Part of the sharing settings is missing in ${home}`)
  await mkdir(home, { recursive: true, mode: 0o700 })
  await promisify(execFile)(binary, ['generate', '--home', home, '--no-port-probing'])
  // Before the first run: the usual port may belong to the user's own Syncthing
  const config = await readFile(files[0]!, 'utf8')
  await writeFile(files[0]!, config
    .replace(/<listenAddress>.*?<\/listenAddress>/gs, '<listenAddress>tcp://127.0.0.1:0</listenAddress>')
    .replace(/<(globalAnnounceEnabled|localAnnounceEnabled|relaysEnabled|natEnabled|crashReportingEnabled)>true/g, '<$1>false')
    .replace(/<urAccepted>.*?</, '<urAccepted>-1<'), { mode: 0o600 })
}

const ended = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null

export async function startSyncthing({ binary, home, onExit }: StartOptions): Promise<Running> {
  await prepare(binary, home)
  const last = join(home, 'running.json')
  // The app was killed and left it running. Only ours knows this key.
  const left = await readFile(last, 'utf8').then(text => JSON.parse(text) as { address: string; key: string }).catch(() => null)
  if (left && await new Client(left.address, left.key).post('system/shutdown').then(() => true, () => false)) {
    await new Promise(resolve => setTimeout(resolve, 2000))
  }

  const address = `127.0.0.1:${await freePort()}`
  const key = randomBytes(32).toString('hex')
  await writeFile(last, JSON.stringify({ address, key }), { mode: 0o600 })
  const child = spawn(binary, ['serve', '--home', home, ...FLAGS], {
    // Not as arguments, which every program can see
    env: { ...process.env, STGUIADDRESS: address, STGUIAPIKEY: key },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let said = ''
  const hear = (data: Buffer) => { said = (said + data).slice(-2000) }
  child.stdout.on('data', hear)
  child.stderr.on('data', hear)
  let failed: Error | null = null
  child.once('error', error => { failed = error })

  // The app may end without stopping it first
  const endToo = () => { child.kill() }
  process.once('exit', endToo)
  child.once('exit', () => process.off('exit', endToo))

  const stop = async () => {
    stopping = true
    if (ended(child) || failed) return
    const gone = new Promise(resolve => child.once('exit', resolve))
    child.kill('SIGTERM')
    const timer = setTimeout(() => child.kill('SIGKILL'), STOP_MS)
    await gone
    clearTimeout(timer)
    await rm(last, { force: true })
  }
  let stopping = false

  const client = new Client(address, key)
  const until = Date.now() + START_MS
  for (;;) {
    if (failed) throw failed
    if (ended(child)) throw new Error(`Syncthing did not start: ${said.trim()}`)
    try {
      const { myID } = await client.get<{ myID: string }>('system/status')
      child.once('exit', () => { if (!stopping) onExit?.() })
      return { id: myID, client, stop }
    } catch (error) {
      if (Date.now() > until) {
        await stop()
        throw error
      }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
}
