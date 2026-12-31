/** Folders shared with other people, and folders others shared with this machine. */

import { execFile } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readdir, readFile, realpath, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { cleanSkip, EDITING, ignoreList, isSkipped, samePath } from '@craft-agent/shared/sonjj/team/ignore'
import { deviceName, readDeviceName } from '@craft-agent/shared/sonjj/team/invite'
import type { Conflict, Invite, JoinedState, OldVersion, Person, SharedFolder } from '@craft-agent/shared/sonjj/team/types'
import { isWithin } from '../shared/trash'
import { list, Merger, originalOf, type Entry } from './conflicts'
import { Presence, type Holder } from './presence'
import { startSyncthing, type Running } from './process'
import { oldVersions, putBack } from './versions'
import { Drafts } from './drafts'

export const SYNC_PORT = 22100
const INVITE_MS = 7 * 24 * 60 * 60 * 1000
const RENEW_MS = 20_000
/** Connecting after a nudge takes about 5 seconds, and another nudge would cut it off */
const NUDGE_MS = 20_000
const KEEP_MS = 30 * 24 * 60 * 60 * 1000
/** How long somebody whose access ended has to be connected to have heard it */
const HEARD_MS = 10_000
/** Something may have the folder open for a moment. After this it stays where it is, and its person is told */
const TRASH_TRIES = 10
const TRASH_MS = 30_000
/** After one of these, what a person has or whether they are there can be different */
const NEWS = 'LocalIndexUpdated,RemoteIndexUpdated,ClusterConfigReceived,DeviceConnected,DeviceDisconnected'
/** How long after the last of them the answers may still change */
const NEWS_MS = 2000
/** Should one ever be missed */
const COMPLETION_MS = 30_000
const KEEP_VERSIONS = { type: 'staggered', params: { maxAge: '2592000' }, cleanupIntervalS: 3600, fsType: 'basic' }

interface Share {
  id: string
  path: string
  /** The path as it was given, when links lead to `path` */
  given?: string
  name: string
  role: 'owner' | 'guest'
  outside: boolean
  /** The owner's machine, for a guest */
  owner?: string
  /** What this person is called on the other machines */
  me: string
  people: { device: string; name: string }[]
  invites: { hash: string; until: number }[]
  /** What this person keeps out, besides what nobody sends */
  skip?: string[]
  /** From the link, until the owner's machine lets this one in */
  secret?: string
  /** The owner's machine has said yes at least once: only then can its no mean that access was taken away */
  accepted?: boolean
  revoked?: boolean
  /** With `revoked`, where the copy is. Not there while moving it to the trash is still tried */
  copy?: 'trash' | 'kept'
  /** Where the owner's machine listens: one port for all its shares */
  port?: number
  /** Whose access ended and who may not know it yet: their machine has to connect once to hear it */
  leaving?: string[]
  /** When its owner stopped sharing. Here only while someone in `leaving` has to be told */
  ended?: number
}

const isLive = (share: Share) => !share.revoked && !share.ended

export interface TeamOptions {
  dir: string
  binary: string
  port?: number
  /** Where the others reach this machine: host names or IP addresses */
  hosts: () => string[]
  /** Paths the app keeps its own things at: never sent when they are in a shared folder */
  appData?: () => string[]
  trash: (path: string) => Promise<void>
  onJoined?: (share: SharedFolder, person: string) => void
  onChange?: () => void
  log?: (message: string, error?: unknown) => void
  now?: () => number
  /** How often to look, in ms */
  every?: number
  /** See Merger */
  sure?: number
}

const hash = (secret: string) => createHash('sha256').update(secret).digest('hex')
const query = (values: Record<string, string>) => new URLSearchParams(values).toString()

export class Team {
  private shares: Share[] = []
  /** What the person here keeps out of every folder */
  private skipped: string[] = []
  private running: Running | null = null
  private starting: Promise<Running> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private closed = false
  private turn: Promise<unknown> = Promise.resolve()
  private restartIn = 1000
  private restartAt = 0
  /** Share → what goes in its `.stignore` */
  private readonly ignores = new Map<string, string>()
  /** Share and machine → since when it is connected */
  private readonly hearing = new Map<string, number>()
  private readonly trashed = new Map<string, { tries: number; at: number }>()
  private readonly complaints = new Map<string, string>()
  private readonly presences = new Map<string, Presence>()
  private readonly typed = new Map<string, Drafts>()
  private readonly mergers = new Map<string, Merger>()
  private readonly conflicts = new Map<string, Conflict[]>()
  private readonly seen = new Map<string, string>()
  private readonly now: () => number
  private renewed = 0
  /** Share and machine → what Syncthing said last: it counts all files for it, too much to ask every second */
  private readonly completions = new Map<string, { at: number; answer: Completion }>()
  private lastNews = { id: 0, at: 0 }
  private readonly nudged = new Map<string, number>()

  constructor(private readonly options: TeamOptions) {
    this.now = options.now ?? Date.now
  }

  private get file() {
    return join(this.options.dir, 'shares.json')
  }

  private get skipFile() {
    return join(this.options.dir, 'skip.json')
  }

  /** One change at a time, or two would save over each other */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.turn.then(work, work)
    this.turn = next.catch(() => {})
    return next
  }

  private async save(): Promise<void> {
    await mkdir(this.options.dir, { recursive: true, mode: 0o700 })
    await writeFile(`${this.file}.new`, JSON.stringify(this.shares, null, 2), { mode: 0o600 })
    await rename(`${this.file}.new`, this.file)
    this.options.onChange?.()
  }

  /** Nothing runs until something is shared */
  async open(): Promise<void> {
    // Also with nothing shared yet: it is for the first folder too
    if (existsSync(this.skipFile)) this.skipped = JSON.parse(await readFile(this.skipFile, 'utf8')) as string[]
    if (!existsSync(this.file)) return
    this.shares = JSON.parse(await readFile(this.file, 'utf8')) as Share[]
    await this.dropOldVersions().catch(error => this.options.log?.('Old versions', error))
    if (!this.shares.some(share => !share.revoked || !share.copy)) return
    // From here on, so that a start that fails is tried again
    this.look()
    if (this.shares.some(share => !share.revoked)) await this.run()
  }

  async close(): Promise<void> {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    await this.turn
    for (const presence of this.presences.values()) await presence.forget().catch(() => {})
    await (this.running ?? await this.starting?.catch(() => null))?.stop()
    this.running = null
  }

  private run(): Promise<Running> {
    if (this.running) return Promise.resolve(this.running)
    return this.starting ??= (async () => {
      const running = await startSyncthing({
        binary: this.options.binary,
        home: join(this.options.dir, 'syncthing'),
        onExit: () => {
          this.running = null
          if (this.closed) return
          this.options.log?.('Syncthing stopped, starting it again')
          this.wait()
        },
      })
      this.running = running
      // Its events are counted from 1 again
      this.lastNews = { id: 0, at: Date.now() }
      this.completions.clear()
      try {
        await this.network()
        await this.repair(running)
      } catch (error) {
        this.running = null
        await running.stop()
        throw error
      }
      if (!this.timer) this.look()
      return running
    })().catch(error => { this.wait(); throw error }).finally(() => { this.starting = null })
  }

  /** Before the next start */
  private wait(): void {
    this.restartAt = Date.now() + this.restartIn
    this.restartIn = Math.min(this.restartIn * 2, 60_000)
  }

  /** The app may have ended between writing down who is in and telling Syncthing */
  private async repair({ client, id }: Running): Promise<void> {
    const folders = await client.get<{ id: string; devices: { deviceID: string }[] }[]>('config/folders')
    const devices = new Set((await client.get<{ deviceID: string }[]>('config/devices')).map(device => device.deviceID))
    for (const share of this.shares.filter(item => isLive(item) && item.role === 'owner')) {
      for (const person of share.people) if (!devices.has(person.device)) await this.addPerson(client, person)
      const there = folders.find(folder => folder.id === share.id)?.devices.map(device => device.deviceID).filter(device => device !== id)
      if (there?.sort().join() !== share.people.map(person => person.device).sort().join()) await this.addFolder(share)
    }
  }

  /** After a share is over: less to listen for, or nothing */
  private async rest(): Promise<void> {
    if (this.shares.some(share => !share.revoked)) return this.network()
    const { running } = this
    this.running = null
    await running?.stop()
  }

  private get port(): number {
    return this.shares.find(share => !share.revoked && share.port)?.port ?? this.options.port ?? SYNC_PORT
  }

  /** Another Syncthing or a second Sonjj Agents may have the usual one. Links name the port, so it is chosen once */
  private async choosePort(): Promise<number> {
    if (this.shares.some(share => !share.revoked && share.role === 'owner')) return this.port
    const usual = this.port
    for (let port = usual; port < usual + 20; port++) if (await isFree(port)) return port
    return usual
  }

  /** Only an owner listens, and only sharing outside this network asks Syncthing's public servers */
  private async network(): Promise<void> {
    const { client } = await this.run()
    // One that ended too: its people have to reach this machine to hear it
    const active = this.shares.filter(share => !share.revoked)
    const outside = active.some(share => share.outside)
    const listen = active.some(share => share.role === 'owner') ? [`tcp://0.0.0.0:${this.port}`] : ['tcp://127.0.0.1:0']
    await client.patch('config/options', {
      listenAddresses: outside ? [...listen, 'dynamic+https://relays.syncthing.net/endpoint'] : listen,
      globalAnnounceEnabled: outside, relaysEnabled: outside, natEnabled: outside,
      localAnnounceEnabled: false, urAccepted: -1, crashReportingEnabled: false, autoUpgradeIntervalH: 0, startBrowser: false, reconnectionIntervalS: 5,
    })
  }

  private async addFolder(share: Share): Promise<void> {
    const { client, id } = await this.run()
    // Before Syncthing knows the folder, or the first look would send everything
    await this.guardSecrets(share)
    await client.put(`config/folders/${share.id}`, {
      id: share.id, label: share.secret ? deviceName(share.secret, share.me) : share.name, path: share.path, type: 'sendreceive',
      devices: [id, ...(share.owner ? [share.owner] : share.people.map(person => person.device))].map(deviceID => ({ deviceID })),
      fsWatcherEnabled: true, fsWatcherDelayS: 1, rescanIntervalS: 3600, maxConflicts: -1,
      versioning: { ...KEEP_VERSIONS, fsPath: this.versions(share.id) },
    })
  }

  private addPerson = (client: Running['client'], { device, name }: { device: string; name: string }) =>
    client.put(`config/devices/${device}`, { deviceID: device, name, addresses: ['dynamic'], autoAcceptFolders: false })

  /** Git can throw the list away, and then `.env` would be sent. True when it had to be written */
  private async guardSecrets(share: Share, isFresh = true): Promise<boolean> {
    // On a drive that is not mounted now, or moved away
    if (!existsSync(share.path)) return false
    let wanted = isFresh ? undefined : this.ignores.get(share.id)
    if (!wanted) {
      const own = (await Promise.all((this.options.appData?.() ?? []).map(real))).filter(path => path !== share.path && isWithin(path, share.path))
      wanted = ignoreList(own.map(path => relative(share.path, path).split(sep).join('/')), this.skipOf(share))
      this.ignores.set(share.id, wanted)
    }
    const file = join(share.path, '.stignore')
    if (await readFile(file, 'utf8').catch(() => null) === wanted) return false
    await writeFile(file, wanted)
    await hideFromGit(share.path)
    return true
  }

  /** Nobody can ask for those of a folder that is no longer shared */
  private async dropOldVersions(): Promise<void> {
    const folder = join(this.options.dir, 'versions')
    for (const id of await readdir(folder).catch(() => [])) {
      if (this.shares.some(share => share.id === id && isLive(share))) continue
      if (this.now() - (await stat(join(folder, id))).mtimeMs > KEEP_MS) await rm(join(folder, id), { recursive: true, force: true })
    }
  }

  private versions = (id: string) => join(this.options.dir, 'versions', id)

  private find(id: string): Share {
    const share = this.shares.find(item => item.id === id && !item.ended)
    if (!share) throw new Error('This folder is not shared')
    return share
  }

  /** What is on its way out of this folder would be the keys of this machine, or of its person */
  private async refusePrivate(path: string): Promise<void> {
    const data = await real(this.options.dir)
    if (isWithin(path, data) || [dirname(data), await real(homedir())].some(folder => isWithin(folder, path))) {
      throw new Error('This folder holds the data of the app or all of your files. Choose a folder inside it')
    }
  }

  /** A shared folder that was moved: Syncthing's mark in it names the share */
  private async movedTo(path: string): Promise<Share | undefined> {
    const lost = this.shares.filter(share => isLive(share) && share.role === 'owner' && !existsSync(share.path))
    if (!lost.length) return
    const marks = join(path, '.stfolder')
    const texts = await Promise.all((await readdir(marks).catch(() => [])).map(name => readFile(join(marks, name), 'utf8').catch(() => '')))
    return lost.find(share => texts.some(text => text.includes(share.id)))
  }

  // ---- The owner

  /** `host`: where the owner's own app reaches this machine, often the only address that works from elsewhere */
  async share(folder: string, { name, me, outside = false, host }: { name?: string; me: string; outside?: boolean; host?: string }): Promise<string> {
    return this.inTurn(async () => {
      const path = await realpath(folder)
      let share = this.shares.find(item => item.path === path && isLive(item)) ?? await this.movedTo(path)
      if (share?.role === 'guest') throw new Error('Only its owner can share this folder')
      if (share && share.path !== path) {
        this.letGo(share)
        share.path = path
        await this.addFolder(share)
      }
      if (!share) {
        await this.refusePrivate(path)
        const outer = this.shares.find(item => isLive(item) && isWithin(path, item.path))
        if (outer) throw new Error(`This folder is inside "${basename(outer.path)}", which is already shared`)
        await refuseOtherSync(path)
        share = { id: `share-${randomUUID()}`, path, name: name ?? basename(path), role: 'owner', outside, me, people: [], invites: [], port: await this.choosePort() }
        await this.add(share)
      } else if (outside && !share.outside) {
        share.outside = true
        await this.network()
      }
      share.given = resolve(folder)
      const secret = randomBytes(32).toString('base64url')
      share.invites = [...share.invites.filter(invite => invite.until > this.now()), { hash: hash(secret), until: this.now() + INVITE_MS }]
      await this.save()
      const { makeInvite } = await import('@craft-agent/shared/sonjj/team/invite')
      const addresses = [...new Set([...(host && !/^(localhost|127\.|::1$)/.test(host) ? [host] : []), ...this.options.hosts()])].slice(0, 8).map(item => `tcp://${item.includes(':') ? `[${item}]` : item}:${this.port}`)
      return makeInvite({ device: (await this.run()).id, addresses, folder: share.id, name: share.name, secret, outside: share.outside })
    })
  }

  /** All of it or nothing: a `.stignore` left behind would look like another Syncthing's */
  private async add(share: Share, first?: () => Promise<void>): Promise<void> {
    const before = this.shares
    this.shares = [...before.filter(item => item.id !== share.id), share]
    try {
      await this.network()
      await first?.()
      await this.addFolder(share)
      await this.save()
    } catch (error) {
      this.shares = before
      await this.running?.client.delete(`config/folders/${share.id}`).catch(() => {})
      await this.clean(share).catch(() => {})
      await this.rest().catch(() => {})
      throw error
    }
    // The copy of another share that was here: what is here now is not it
    for (const old of this.shares) if (old.revoked && !old.copy && old.path === share.path) old.copy = 'trash'
  }

  private async letIn(): Promise<void> {
    if (!this.shares.some(share => isLive(share) && share.invites.some(invite => invite.until > this.now()))) return
    const { client } = await this.run()
    const strangers = await client.get<Record<string, { name: string }> | null>('cluster/pending/devices')
    for (const [device, { name }] of Object.entries(strangers ?? {})) await this.admit(device, name)
    // Someone who has another folder already, or had this one before, is no stranger: the link comes with the folder
    const offers = await client.get<Record<string, { offeredBy: Record<string, { label: string }> }> | null>('cluster/pending/folders')
    for (const [folder, { offeredBy }] of Object.entries(offers ?? {})) {
      for (const [device, { label }] of Object.entries(offeredBy)) await this.admit(device, label, folder)
    }
  }

  private async admit(device: string, introduction: string, folder?: string): Promise<void> {
    const asked = readDeviceName(introduction)
    if (!asked) return
    const key = hash(asked.secret)
    const share = this.shares.find(item => isLive(item) && (!folder || item.id === folder) && item.invites.some(invite => invite.hash === key && invite.until > this.now()))
    if (!share) return
    // Used up before the person gets in: a second machine with the same link finds nothing
    const { invites, people, leaving } = share
    const person = { device, name: asked.name }
    share.invites = invites.filter(invite => invite.hash !== key)
    share.people = [...people.filter(item => item.device !== device), person]
    share.leaving = leaving?.filter(item => item !== device)
    try {
      await this.save()
      await this.addPerson((await this.run()).client, person)
      await this.addFolder(share)
    } catch (error) {
      // The link still counts, for the next look
      Object.assign(share, { invites, people, leaving })
      await this.save()
      throw error
    }
    this.options.onJoined?.(await this.describe(share), asked.name)
  }

  async revoke(id: string, device: string): Promise<void> {
    await this.inTurn(async () => {
      const share = this.find(id)
      const { people, leaving = [] } = share
      share.people = people.filter(person => person.device !== device)
      share.leaving = [...new Set([...leaving, device])]
      try {
        // The machine stays known to Syncthing, so its app hears "no" and not silence
        await this.addFolder(share)
      } catch (error) {
        // Still in, so still in the list
        Object.assign(share, { people, leaving })
        throw error
      }
      await this.save()
    })
  }

  /** Stops for everyone; the files stay where they are */
  async unshare(id: string): Promise<void> {
    await this.inTurn(async () => {
      const share = this.find(id)
      const leaving = [...new Set([...share.leaving ?? [], ...share.people.map(person => person.device)])]
      await this.forget(share, leaving.length ? { ...share, people: [], invites: [], leaving, ended: this.now() } : undefined)
      await this.clean(share)
      await this.rest()
    })
  }

  /** Those who have been connected for a while know that their access is over. After 30 days nobody is waited for */
  private async tell(): Promise<void> {
    const waiting = this.shares.filter(share => !share.revoked && share.leaving?.length)
    if (!waiting.length) return
    const { connections } = await (await this.run()).client.get<Connections>('system/connections')
    let isNew = false
    for (const share of waiting) {
      const left = share.leaving!.filter(device => {
        const key = `${share.id}:${device}`
        if (!connections[device]?.connected) {
          this.hearing.delete(key)
          return true
        }
        if (!this.hearing.has(key)) this.hearing.set(key, this.now())
        return this.now() - this.hearing.get(key)! < HEARD_MS
      })
      if (left.length === share.leaving!.length) continue
      share.leaving = left
      isNew = true
    }
    const over = this.shares.filter(share => share.ended && (!share.leaving?.length || this.now() - share.ended > KEEP_MS))
    if (over.length) this.shares = this.shares.filter(share => !over.includes(share))
    if (isNew || over.length) await this.save()
    if (over.length) await this.rest()
  }

  /** What syncing put in the folder. With it there, the folder would look synced by something else */
  private clean = (share: Share) =>
    Promise.all(['.stignore', '.stfolder', EDITING].map(name => rm(join(share.path, name), { recursive: true, force: true })))

  /** What is remembered about it in its place */
  private letGo({ id }: Share): void {
    for (const known of [this.typed, this.presences, this.mergers, this.conflicts, this.seen, this.ignores, this.trashed, this.complaints]) known.delete(id)
  }

  private async forget(share: Share, instead?: Share): Promise<void> {
    await this.presences.get(share.id)?.forget().catch(() => {})
    await this.typed.get(share.id)?.end().catch(() => {})
    // Syncthing let go of a revoked one already
    if (!share.revoked) await (await this.run()).client.delete(`config/folders/${share.id}`)
    this.letGo(share)
    for (const key of this.completions.keys()) if (key.startsWith(`${share.id}:`)) this.completions.delete(key)
    this.shares = this.shares.flatMap(item => item !== share ? [item] : instead ? [instead] : [])
    await rm(join(this.options.dir, 'bases', share.id), { recursive: true, force: true })
    // Kept for 30 days from now
    await utimes(this.versions(share.id), new Date(this.now()), new Date(this.now())).catch(() => {})
    await this.save()
  }

  private skipOf = ({ skip = [] }: Share) => [...this.skipped, ...skip]

  skippedEverywhere = async (): Promise<string[]> => this.skipped

  /** For every folder on this machine, those that are shared or joined later too */
  async skipEverywhere(lines: string[]): Promise<void> {
    await this.inTurn(async () => {
      const skipped = cleanSkip(lines)
      await mkdir(this.options.dir, { recursive: true, mode: 0o700 })
      await writeFile(`${this.skipFile}.new`, JSON.stringify(skipped), { mode: 0o600 })
      await rename(`${this.skipFile}.new`, this.skipFile)
      this.skipped = skipped
      this.ignores.clear()
      // One in trouble does not stop the others; its list is written at a later look
      for (const share of this.shares.filter(isLive)) {
        await this.attempt(share.id, async () => { if (await this.guardSecrets(share)) await this.push(share) })
      }
    })
  }

  /** Files already there stay on every machine; they only stop following each other */
  async skip(id: string, lines: string[]): Promise<void> {
    await this.inTurn(async () => {
      const share = this.find(id)
      if (!isLive(share)) throw new Error('This folder is not shared')
      if (!existsSync(share.path)) throw new Error('This folder is not there now')
      const before = share.skip
      share.skip = cleanSkip(lines)
      try {
        // Saved first: a list only in `.stignore` would be written over at the next look
        await this.save()
        await this.guardSecrets(share)
      } catch (error) {
        share.skip = before
        this.ignores.delete(id)
        await this.save().catch(() => {})
        throw error
      }
      await this.push(share)
    })
  }

  /** Paths come from the app: only what is a conflict here now */
  async resolve(id: string, copy: string, keep: 'original' | 'copy' | 'both'): Promise<void> {
    await this.inTurn(async () => {
      const share = this.find(id)
      const left = this.conflicts.get(id) ?? []
      if (!left.some(conflict => conflict.copy === copy)) throw new Error('This conflict is over')
      await this.merger(share).decide(copy, keep, path => this.push(share, path))
      this.conflicts.set(id, left.filter(conflict => conflict.copy !== copy))
      this.options.onChange?.()
    })
  }

  versionsOf = async (id: string) => oldVersions((await this.run()).client, this.find(id).id)
  putBack = async (id: string, versions: Pick<OldVersion, 'path' | 'time'>[]) => putBack((await this.run()).client, this.find(id).id, versions)

  // ---- A guest

  async join(invite: Invite, { me, into }: { me: string; into: string }): Promise<string> {
    return this.inTurn(async () => {
      const known = this.shares.find(share => share.id === invite.folder && isLive(share))
      if (known?.role === 'owner') throw new Error('This folder is already here')
      if (known) {
        // Joined, and the app got no further; or the first link was too old
        if (!known.accepted && known.owner === invite.device) {
          known.secret = invite.secret
          await this.save()
          await this.meetOwner(invite)
          await this.addFolder(known)
        }
        return known.path
      }
      // Files already there would be sent to everyone
      if ((await readdir(into).catch(() => [])).length) throw new Error('Choose an empty folder')
      await mkdir(into, { recursive: true })
      const path = await realpath(into)
      await this.refusePrivate(path)
      await refuseOtherSync(path)
      // When access ends the copy goes to the trash, and the other Syncthing would delete it everywhere
      for (let folder = dirname(path); ; folder = dirname(folder)) {
        if (isMarked(folder)) throw new Error(`This folder is inside "${basename(folder)}", which Syncthing already syncs. Use a folder outside it`)
        if (folder === dirname(folder)) break
      }
      const share: Share = { id: invite.folder, path, given: resolve(into), name: invite.name, role: 'guest', outside: invite.outside, owner: invite.device, secret: invite.secret, me, people: [], invites: [] }
      await this.add(share, () => this.meetOwner(invite))
      return path
    })
  }

  private async meetOwner(invite: Invite): Promise<void> {
    const { client } = await this.run()
    await this.introduce()
    await client.put(`config/devices/${invite.device}`, {
      deviceID: invite.device, name: invite.name, addresses: [...invite.addresses, ...(invite.outside ? ['dynamic'] : [])], autoAcceptFolders: false,
    })
  }

  /** The name a stranger's machine gives. The secret goes only to a machine with the certificate from the link. */
  private async introduce(): Promise<void> {
    const { client, id } = await this.run()
    const asking = this.shares.findLast(share => share.secret && !share.revoked)
    await client.patch(`config/devices/${id}`, { name: asking ? deviceName(asking.secret!, asking.me) : this.shares.at(-1)?.me ?? '' })
  }

  private async hearNews(): Promise<void> {
    const { client } = await this.run()
    try {
      const news = await client.get<{ id: number }[] | null>(`events?${query({ since: String(this.lastNews.id), timeout: '0', events: NEWS })}`)
      if (news?.length) this.lastNews = { id: news.at(-1)!.id, at: Date.now() }
    } catch (error) {
      // Not known whether there was any
      this.lastNews.at = Date.now()
      throw error
    }
  }

  private async completion({ id }: Share, device: string): Promise<Completion> {
    const key = `${id}:${device}`
    const last = this.completions.get(key)
    if (last && last.at - this.lastNews.at > NEWS_MS && Date.now() - last.at < COMPLETION_MS) return last.answer
    const at = Date.now()
    const answer = await (await this.run()).client.get<Completion>(`db/completion?${query({ folder: id, device })}`)
    this.completions.set(key, { at, answer })
    return answer
  }

  private async askOwner(share: Share): Promise<void> {
    const { client } = await this.run()
    const { remoteState } = await this.completion(share, share.owner!)
    if (remoteState === 'valid' && !share.accepted) {
      share.accepted = true
      delete share.secret
      await this.save()
      await this.addFolder(share)
      await this.introduce()
    }
    if (remoteState === 'unknown') await this.nudge(share.owner!)
    // Being offline is "unknown", which never means this
    if (remoteState !== 'notSharing' || !share.accepted) return
    share.revoked = true
    await this.presences.get(share.id)?.forget().catch(() => {})
    this.presences.delete(share.id)
    await client.delete(`config/folders/${share.id}`)
    await this.save()
    await this.throwAway(share)
    await this.rest()
  }

  /** Not deleted: work that was never sent may be in it */
  private async throwAway(share: Share): Promise<void> {
    const { tries, at } = this.trashed.get(share.id) ?? { tries: 0, at: -Infinity }
    if (this.now() - at < TRASH_MS) return
    this.trashed.set(share.id, { tries: tries + 1, at: this.now() })
    try {
      if (existsSync(share.path)) await this.options.trash(share.path)
      share.copy = 'trash'
    } catch (error) {
      this.options.log?.(`Could not move ${share.path} to the trash`, error)
      if (tries + 1 < TRASH_TRIES) return
      share.copy = 'kept'
    }
    await this.save()
  }

  /** After a few lost connections Syncthing waits a minute between tries; the owner's machine may be back already */
  private async nudge(device: string): Promise<void> {
    const { client } = await this.run()
    const { connections } = await client.get<Connections>('system/connections')
    if (connections[device]?.connected || this.now() - (this.nudged.get(device) ?? 0) < NUDGE_MS) return
    this.nudged.set(device, this.now())
    await client.post(`system/pause?${query({ device })}`)
    await client.post(`system/resume?${query({ device })}`)
  }

  async leave(id: string): Promise<void> {
    await this.inTurn(async () => {
      const share = this.find(id)
      await this.forget(share)
      // Given back already: the folder is in the trash
      if (!share.revoked) await this.clean(share)
      await this.rest()
    })
  }

  // ---- Both

  private look(): void {
    this.timer = setTimeout(async () => {
      const needs = this.running || this.starting || this.shares.some(share => !share.revoked)
      if (needs && !this.running && !this.starting && Date.now() >= this.restartAt) await this.run().catch(error => this.options.log?.('Syncthing does not start', error))
      if (this.running || this.shares.some(share => share.revoked && !share.copy)) await this.inTurn(() => this.check())
      if (!this.closed) this.look()
    }, this.options.every ?? 1000)
    this.timer.unref?.()
  }

  private async check(): Promise<void> {
    if (this.running) {
      await this.attempt('news', () => this.hearNews())
      await this.attempt('new people', () => this.letIn())
      await this.attempt('people who left', () => this.tell())
    }
    const renew = this.now() - this.renewed >= RENEW_MS
    if (renew) this.renewed = this.now()
    // One in trouble does not stop the others
    for (const share of this.shares.filter(item => item.revoked && !item.copy)) await this.attempt(share.id, () => this.throwAway(share))
    for (const share of this.shares.filter(isLive)) {
      if (!this.running) return
      await this.attempt(share.id, async () => {
        if (await this.guardSecrets(share, renew)) await this.push(share)
        if (renew) await this.presences.get(share.id)?.renew()
        if (share.role === 'guest') await this.askOwner(share)
        if (!share.revoked) await this.tidy(share)
      })
    }
    if (this.running) this.restartIn = 1000
  }

  /** Looks every second: the same trouble is written down once */
  private async attempt(what: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work()
      this.complaints.delete(what)
    } catch (error) {
      const said = String(error)
      if (this.complaints.get(what) === said) return
      this.complaints.set(what, said)
      this.options.log?.(`Sharing: ${what}`, error)
    }
  }

  private async tidy(share: Share): Promise<void> {
    const { client } = await this.run()
    const status = await client.get<{ state: string; needTotalItems: number; sequence: number }>(`db/status?${query({ folder: share.id })}`)
    if (status.state !== 'idle' || status.needTotalItems > 0) return
    const people = share.role === 'owner' ? await this.people(share) : []
    const together = people.every(person => person.connected && person.missing === 0)
    const mark = `${status.sequence}:${together}`
    if (this.seen.get(share.id) === mark && !(together && this.mergers.get(share.id)?.due(this.now()))) return
    const items = list(await client.get<Entry[]>(`db/browse?${query({ folder: share.id })}`))
    let left: Conflict[]
    if (share.role === 'owner') {
      const merger = this.merger(share)
      await (await this.drafts(share)).take(items)
      left = await merger.settle(items, path => this.push(share, path))
      if (together) await merger.remember(items, this.now())
    } else {
      left = items.flatMap(({ path }) => { const original = originalOf(path); return original ? [{ original, copy: path }] : [] })
    }
    this.seen.set(share.id, mark)
    if (JSON.stringify(left) === JSON.stringify(this.conflicts.get(share.id) ?? [])) return
    this.conflicts.set(share.id, left)
    this.options.onChange?.()
  }

  private merger(share: Share): Merger {
    let merger = this.mergers.get(share.id)
    if (!merger) this.mergers.set(share.id, merger = new Merger(share.path, join(this.options.dir, 'bases', share.id), this.versions(share.id), this.options.sure, this.options.log))
    return merger
  }

  private async drafts(share: Share): Promise<Drafts> {
    let drafts = this.typed.get(share.id)
    if (!drafts) {
      const { id } = await this.run()
      this.typed.set(share.id, drafts = new Drafts(share.path, id, path => this.push(share, path), (path, text) => this.merger(share).wrote(path, text)))
    }
    return drafts
  }

  private async presence(share: Share): Promise<Presence> {
    let presence = this.presences.get(share.id)
    if (!presence) {
      const { id } = await this.run()
      this.presences.set(share.id, presence = new Presence(share.path, id, share.me, path => this.push(share, path), this.now))
    }
    return presence
  }

  /** Without a path, all of it */
  private async push(share: Share, path?: string): Promise<void> {
    await (await this.run()).client.post(`db/scan?${query({ folder: share.id, ...(path !== undefined && { sub: path }) })}`)
  }

  private async people(share: Share): Promise<Person[]> {
    const { client } = await this.run()
    const { connections } = await client.get<Connections>('system/connections')
    return Promise.all(share.people.map(async ({ device, name }) => {
      const { needItems, needDeletes } = await this.completion(share, device)
      return { device, name, connected: connections[device]?.connected ?? false, missing: needItems + needDeletes }
    }))
  }

  private async describe(share: Share): Promise<SharedFolder> {
    const { id, path, given, name, role, outside, copy, skip = [] } = share
    const known = { id, path: given ?? path, real: path, name, role, outside, skip, conflicts: this.conflicts.get(id) ?? [], people: [] }
    if (share.revoked) return { ...known, state: 'revoked', ...(copy && { copy }) }
    try {
      const problem = await this.problemOf(share)
      return {
        ...known, ...(problem && { problem }),
        ...(role === 'owner' ? { people: await this.people(share) } : { state: await this.stateOf(share) }),
      }
    } catch (error) {
      // Syncthing is not there: who is in must stay in sight
      return {
        ...known, problem: error instanceof Error ? error.message : String(error),
        ...(role === 'owner' ? { people: share.people.map(({ device, name }) => ({ device, name, connected: false, missing: 0 })) } : { state: share.accepted ? 'offline' : 'joining' }),
      }
    }
  }

  private async problemOf(share: Share): Promise<string | undefined> {
    const { client } = await this.run()
    const status = await client.get<{ error: string; pullErrors: number }>(`db/status?${query({ folder: share.id })}`)
    if (status.error) return status.error
    if (status.pullErrors) {
      const { errors } = await client.get<{ errors: { path: string; error: string }[] | null }>(`folder/errors?${query({ folder: share.id })}`)
      if (errors?.[0]) return `${errors[0].path}: ${errors[0].error}`
    }
    if (share.role !== 'owner') return
    const { connectionServiceStatus } = await client.get<{ connectionServiceStatus: Record<string, { error: string | null }> }>('system/status')
    return connectionServiceStatus[`tcp://0.0.0.0:${this.port}`]?.error ?? undefined
  }

  private async stateOf(share: Share): Promise<JoinedState> {
    if (!share.accepted) return 'joining'
    const { client } = await this.run()
    const { connections } = await client.get<Connections>('system/connections')
    if (!connections[share.owner!]?.connected) return 'offline'
    const mine = await client.get<{ needTotalItems: number; state: string }>(`db/status?${query({ folder: share.id })}`)
    const theirs = await this.completion(share, share.owner!)
    return mine.needTotalItems || theirs.needItems || mine.state !== 'idle' ? 'syncing' : 'synced'
  }

  list = (): Promise<SharedFolder[]> => Promise.all(this.shares.filter(share => !share.ended).map(share => this.describe(share)))

  folders = (): string[] => this.shares.filter(isLive).map(share => share.path)

  /** The shared file at this path. One that is not synced is like any other file: nobody else has to know, or writes it */
  private async at(path: string): Promise<{ share: Share; inside: string } | null> {
    if (!this.shares.length) return null
    const wanted = samePath(await real(path))
    for (const share of this.shares) {
      const root = samePath(share.path)
      if (!isLive(share) || !wanted.startsWith(root + sep)) continue
      const inside = wanted.slice(root.length + 1).split(sep).join('/')
      return isSkipped(inside, this.ignores.get(share.id) ?? ignoreList([], this.skipOf(share))) ? null : { share, inside }
    }
    return null
  }

  /** The name of whoever is changing this file on another machine */
  async whoEdits(path: string): Promise<string | null> {
    const found = await this.at(path)
    return found ? (await (await this.presence(found.share)).others()).get(found.inside) ?? null : null
  }

  async editing(path: string, now: boolean, holder: Holder = 'person'): Promise<void> {
    const found = await this.at(path)
    if (!found) return
    const presence = await this.presence(found.share)
    await (now ? presence.start(found.inside, holder) : presence.end(found.inside, holder))
    if (!now && holder === 'person') await this.typed.get(found.share.id)?.end(found.inside)
  }

  /** While somebody else is in the file too, the owner's machine writes it for both. False: write it here, as always. */
  async draft(path: string, base: string, text: string): Promise<boolean> {
    const found = await this.at(path)
    if (found?.share.role !== 'guest') return false
    const { share, inside } = found
    if (!(await (await this.presence(share)).others()).has(inside)) return false
    const { client } = await this.run()
    const { remoteState } = await client.get<{ remoteState: string }>(`db/completion?${query({ folder: share.id, device: share.owner! })}`)
    return remoteState === 'valid' && await (await this.drafts(share)).send(inside, base, text)
  }

  async saved(path: string, text?: string): Promise<void> {
    const found = await this.at(path)
    if (!found) return
    if (found.share.role === 'owner') await this.merger(found.share).wrote(found.inside, text)
    await this.push(found.share, found.inside)
  }

  /** Waits while a newer version of this file is on its way here */
  async arrived(path: string, patience = 5000): Promise<boolean> {
    const found = await this.at(path)
    if (!found) return true
    const { client } = await this.run()
    for (const until = Date.now() + patience; ;) {
      const file = await client.get<{ local?: { version?: string[] }; global?: { version?: string[] } }>(`db/file?${query({ folder: found.share.id, file: found.inside })}`).catch(() => null)
      if (!file || JSON.stringify(file.local?.version) === JSON.stringify(file.global?.version)) return true
      if (Date.now() > until) return false
      await new Promise(resolve => setTimeout(resolve, 200))
    }
  }
}

interface Completion { needItems: number; needDeletes: number; remoteState: string }
interface Connections { connections: Record<string, { connected: boolean }> }

const isFree = (port: number) => new Promise<boolean>(answer => {
  const server = createServer().once('error', () => answer(false)).listen(port, '0.0.0.0', () => server.close(() => answer(true)))
})

/** Thrown away or committed there, the list would not do its work. */
async function hideFromGit(folder: string): Promise<void> {
  try {
    const { stdout } = await promisify(execFile)('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd: folder })
    const file = resolve(folder, stdout.trim())
    const text = await readFile(file, 'utf8').catch(() => '')
    const missing = ['.stignore', '.stfolder/'].filter(line => !text.split(/\r?\n/).includes(line))
    if (!missing.length) return
    await mkdir(dirname(file), { recursive: true })
    await appendFile(file, `${text && !text.endsWith('\n') ? '\n' : ''}${missing.join('\n')}\n`)
  } catch {
    // No Git here
  }
}

/** Without links on the way; the file itself may not exist yet */
async function real(path: string): Promise<string> {
  const parent = dirname(path)
  if (parent === path) return path
  return realpath(path).catch(async () => join(await real(parent), basename(path)))
}

const isMarked = (folder: string) => existsSync(join(folder, '.stfolder')) || existsSync(join(folder, '.stignore'))

/**
 * Two Syncthings in one folder read the same `.stignore`, so ours would change what the user's own one sends.
 * One that syncs a folder further up is fine: it only reads the list at its own root.
 */
async function refuseOtherSync(path: string): Promise<void> {
  if (isMarked(path)) throw new Error('Syncthing already syncs this folder. Remove it there first, then delete .stfolder and .stignore in it')
  let folders = [path]
  for (let looked = 0; folders.length && looked < 20_000;) {
    const next: string[] = []
    for (const folder of folders) {
      looked++
      for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
        if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name === '.git') continue
        const inner = join(folder, entry.name)
        if (isMarked(inner)) throw new Error(`Syncthing already syncs "${relative(path, inner)}" in this folder. Use a folder without it`)
        next.push(inner)
      }
    }
    folders = next
  }
}
