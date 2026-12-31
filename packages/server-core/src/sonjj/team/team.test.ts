/** Two real Syncthings on this machine. Needs SONJJ_SYNCTHING, the path of the program. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { connect, createServer } from 'node:net'
import { makeInvite, readInvite } from '@craft-agent/shared/sonjj/team/invite'
import { Client } from './client'
import { Team, type TeamOptions } from './team'

const binary = process.env.SONJJ_SYNCTHING ?? ''
const read = (path: string) => readFile(path, 'utf8').catch(() => null)

async function until(check: () => unknown, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await check()) return
  throw new Error(`Never happened: ${check}`)
}

function world(port: number) {
  const teams: Team[] = []
  const it = { root: '', joined: [] as string[], trashed: [] as string[], time: 0 }
  const make = async (name: string, more: Partial<TeamOptions> = {}) => {
    const team = new Team({
      dir: join(it.root, name, 'data'), binary, port, hosts: () => ['127.0.0.1'], every: 200, sure: 1500, now: () => Date.now() + it.time,
      trash: async path => { it.trashed.push(path); await rename(path, `${path}-trashed`) }, onJoined: (_share, person) => it.joined.push(person), ...more,
    })
    teams.push(team)
    await team.open()
    return team
  }
  const pair = async () => {
    it.root = await mkdtemp(join(tmpdir(), 'team-'))
    const here = join(it.root, 'Tài liệu')
    const there = join(it.root, 'lan/Tài liệu')
    await mkdir(here)
    await writeFile(join(here, 'a.md'), 'one\ntwo\nthree\nfour\nfive\n')
    const owner = await make('owner')
    const guest = await make('guest')
    const link = await owner.share(here, { me: 'Sonjj' })
    await guest.join(readInvite(link)!, { me: 'Lan', into: there })
    await until(() => read(join(there, 'a.md')))
    return { owner, guest, here, there, link }
  }
  const end = async () => {
    await Promise.all(teams.map(team => team.close()))
    await rm(it.root, { recursive: true, force: true })
  }
  return { it, make, pair, end }
}
const synced = async (owner: Team, guest: Team) => {
  const look = async () => ({ guest: (await guest.list())[0]!.state, people: (await owner.list())[0]!.people })
  await until(async () => {
    const { guest: state, people } = await look()
    return state === 'synced' && people.every(person => person.connected && !person.missing)
  }).catch(async () => { throw new Error(`Not synced: ${JSON.stringify(await look())}`) })
}

describe.skipIf(!binary)('sharing', () => {
  const w = world(23210)
  let p: Awaited<ReturnType<typeof w.pair>>
  beforeAll(async () => { p = await w.pair() }, 60_000)
  afterAll(w.end, 30_000)

  test('a link is enough, and works once', async () => {
    expect(w.it.joined).toEqual(['Lan'])
    const thief = await w.make('thief')
    await thief.join(readInvite(p.link)!, { me: 'Thief', into: join(w.it.root, 'thief/x') })
    await Bun.sleep(3000)
    expect((await p.owner.list())[0]!.people.map(person => person.name)).toEqual(['Lan'])
    expect(existsSync(join(w.it.root, 'thief/x/a.md'))).toBe(false)
    expect((await thief.list())[0]!.state).toBe('joining')
  }, 30_000)

  test('secrets stay on their machine', async () => {
    await writeFile(join(p.here, '.env.local'), 'secret')
    await writeFile(join(p.here, 'b.md'), 'b')
    await p.owner.saved(join(p.here, 'b.md'))
    await until(() => read(join(p.there, 'b.md')))
    expect(existsSync(join(p.there, '.env.local'))).toBe(false)
  }, 30_000)

  test('others see who is changing a file', async () => {
    await p.guest.editing(join(p.there, 'a.md'), true)
    await until(() => p.owner.whoEdits(join(p.here, 'a.md')))
    expect(await p.owner.whoEdits(join(p.here, 'a.md'))).toBe('Lan')
    await p.guest.editing(join(p.there, 'a.md'), false)
    await until(async () => !await p.owner.whoEdits(join(p.here, 'a.md')))
    await symlink(p.there, join(w.it.root, 'link'))
    await p.guest.editing(join(w.it.root, 'link/new.md'), true)
    await until(async () => await p.owner.whoEdits(join(p.here, 'new.md')) === 'Lan')
  }, 30_000)

  test('a stopped owner is not a no; taking access away moves the copy to the trash', async () => {
    await synced(p.owner, p.guest)
    await p.owner.close()
    await until(async () => (await p.guest.list())[0]!.state === 'offline')
    await Bun.sleep(1500)
    expect(existsSync(join(p.there, 'a.md'))).toBe(true)
    const owner = await w.make('owner')
    await synced(owner, p.guest)
    const [share] = await owner.list()
    await owner.revoke(share!.id, share!.people[0]!.device)
    await until(() => w.it.trashed.length)
    expect((await p.guest.list())[0]!.state).toBe('revoked')
    expect(await read(join(p.here, 'a.md'))).toContain('one')

    const again = join(w.it.root, 'lan/again')
    await p.guest.join(readInvite(await owner.share(p.here, { me: 'Sonjj' }))!, { me: 'Lan 2', into: again })
    await until(() => read(join(again, 'a.md')))
    const second = join(w.it.root, 'second')
    await mkdir(second)
    await writeFile(join(second, 's.md'), 's')
    await p.guest.join(readInvite(await owner.share(second, { me: 'Sonjj' }))!, { me: 'Lan 2', into: join(w.it.root, 'lan/second') })
    await until(() => read(join(w.it.root, 'lan/second/s.md')))
    expect((await owner.list()).map(item => item.people.map(person => person.name))).toEqual([['Lan 2'], ['Lan 2']])
    await until(async () => !(await readFile(join(w.it.root, 'guest/data/syncthing/config.xml'), 'utf8')).includes('sj1.'))
  }, 90_000)
})

describe.skipIf(!binary)('two people changing the same things', () => {
  const w = world(23220)
  let p: Awaited<ReturnType<typeof w.pair>>
  const apart = async (work: () => Promise<unknown>) => {
    await synced(p.owner, p.guest)
    // Longer than `sure`
    await Bun.sleep(3000)
    await p.guest.close()
    await work()
    p.guest = await w.make('guest')
  }
  beforeAll(async () => { p = await w.pair() }, 60_000)
  afterAll(w.end, 30_000)
  const copies = async (folder: string) => (await readdir(folder)).filter(name => name.includes('sync-conflict'))

  test('different lines are merged, the same line is left to them, a deleted file comes back', async () => {
    const text = 'one\ntwo\nthree\nfour\nfive\n'
    await writeFile(join(p.here, 'same.md'), text)
    await writeFile(join(p.here, 'gone.md'), text)
    await until(async () => await read(join(p.there, 'same.md')) && await read(join(p.there, 'gone.md')))
    await apart(async () => {
      await writeFile(join(p.here, 'a.md'), text.replace('one', 'ONE'))
      await writeFile(join(p.there, 'a.md'), text.replace('five', 'FIVE'))
      await writeFile(join(p.here, 'same.md'), text.replace('two', 'A'))
      await writeFile(join(p.there, 'same.md'), text.replace('two', 'B'))
      await rm(join(p.here, 'gone.md'))
      await writeFile(join(p.there, 'gone.md'), `${text}six\n`)
    })
    const merged = 'ONE\ntwo\nthree\nfour\nFIVE\n'
    await until(async () => await read(join(p.here, 'a.md')) === merged && await read(join(p.there, 'a.md')) === merged)
    await until(async () => await read(join(p.here, 'gone.md')) === `${text}six\n` && await read(join(p.there, 'gone.md')) === `${text}six\n`)
    await until(async () => (await p.owner.list())[0]!.conflicts.length === 1)
    expect((await p.owner.list())[0]!.conflicts[0]!.original).toBe('same.md')
    await until(async () => (await copies(p.there)).length === 1)
    expect((await copies(p.here)).length).toBe(1)
  }, 90_000)
})

describe.skipIf(!binary)('what is refused', () => {
  const w = world(23230)
  beforeAll(async () => { w.it.root = await mkdtemp(join(tmpdir(), 'team-')) })
  afterAll(w.end, 30_000)

  test('folders that something else syncs, folders with files, old links', async () => {
    const owner = await w.make('owner')
    const at = (path: string) => join(w.it.root, path)
    await mkdir(at('vault/.stfolder'), { recursive: true })
    await mkdir(at('vault/inner'))
    await mkdir(at('outer/vault/.stfolder'), { recursive: true })
    for (const [folder, why] of [['vault', 'already syncs this folder'], ['outer', 'already syncs "vault"']] as const) {
      await expect(owner.share(at(folder), { me: 'S' })).rejects.toThrow(why)
    }
    await mkdir(at('mine/inner'), { recursive: true })
    await writeFile(at('mine/a.md'), 'a')
    const link = await owner.share(at('mine'), { me: 'S' })
    const guest = await w.make('guest')
    await expect(guest.join(readInvite(link)!, { me: 'L', into: at('vault') })).rejects.toThrow('empty')
    await expect(guest.join(readInvite(link)!, { me: 'L', into: at('vault/new') })).rejects.toThrow('inside "vault"')
    await expect(owner.share(at('mine/inner'), { me: 'S' })).rejects.toThrow('already shared')
    w.it.time = 8 * 24 * 3600 * 1000
    await guest.join(readInvite(makeInvite(readInvite(link)!))!, { me: 'L', into: at('late') })
    await Bun.sleep(3000)
    expect((await owner.list())[0]!.people).toEqual([])
  }, 40_000)
})

describe.skipIf(!binary)('inside a folder that another Syncthing syncs', () => {
  const w = world(23270)
  beforeAll(async () => { w.it.root = await mkdtemp(join(tmpdir(), 'team-')) })
  afterAll(w.end, 30_000)

  test('both keep syncing, and ending the share leaves the folder alone', async () => {
    const at = (path: string) => join(w.it.root, path)
    await mkdir(at('vault/team'), { recursive: true })
    await writeFile(at('vault/top.md'), 'mine')
    await writeFile(at('vault/team/a.md'), 'a')
    const [other, desk, owner, guest] = [await w.make('other'), await w.make('desk'), await w.make('owner'), await w.make('guest')]
    await desk.join(readInvite(await other.share(at('vault'), { me: 'S' }))!, { me: 'Desk', into: at('desk/vault') })
    await until(() => read(at('desk/vault/team/a.md')))
    const list = await read(at('vault/.stignore'))

    await guest.join(readInvite(await owner.share(at('vault/team'), { me: 'S' }))!, { me: 'Lan', into: at('lan/team') })
    await until(() => read(at('lan/team/a.md')))
    expect(existsSync(at('lan/team/top.md'))).toBe(false)
    await writeFile(at('lan/team/guest.md'), 'from the guest')
    await guest.saved(at('lan/team/guest.md'))
    await until(() => read(at('desk/vault/team/guest.md')), 45_000)
    await writeFile(at('desk/vault/team/desk.md'), 'from the desk')
    await desk.saved(at('desk/vault/team/desk.md'))
    await until(() => read(at('lan/team/desk.md')), 45_000)
    expect(await read(at('vault/.stignore'))).toBe(list)

    const share = (await owner.list())[0]!
    await owner.revoke(share.id, share.people[0]!.device)
    await until(() => w.it.trashed.length)
    await Bun.sleep(2000)
    for (const folder of ['vault', 'desk/vault']) {
      for (const file of ['top.md', 'team/a.md', 'team/guest.md', 'team/desk.md']) expect(await read(at(`${folder}/${file}`))).toBeTruthy()
    }
  }, 150_000)
})

describe.skipIf(!binary)('what is not synced', () => {
  const w = world(23280)
  let p: Awaited<ReturnType<typeof w.pair>>
  beforeAll(async () => { p = await w.pair() }, 60_000)
  afterAll(w.end, 30_000)
  const here = (path: string) => join(p.here, path)
  const there = (path: string) => join(p.there, path)
  const put = async (path: string, text = 'x') => { await mkdir(join(path, '..'), { recursive: true }); await writeFile(path, text) }
  const skip = async (team: Team, lines: string[]) => team.skip((await team.list())[0]!.id, lines)
  /** Both have sent and received all there was up to now */
  const settled = async (name: string) => {
    await put(here(`${name}-1.md`))
    await until(() => read(there(`${name}-1.md`)))
    await put(there(`${name}-2.md`))
    await until(() => read(here(`${name}-2.md`)))
  }

  test('keys, and settings that start programs, go neither way', async () => {
    const files = ['.ssh/id_rsa', 'deep/server.pem', 'credentials.json', '.vscode/tasks.json', '.GIT/hooks/pre-commit', '.cursor/mcp.json']
    for (const file of files) { await put(here(`o/${file}`)); await put(there(`g/${file}`)) }
    await settled('keys')
    for (const file of files) expect([existsSync(there(`o/${file}`)), existsSync(here(`g/${file}`))]).toEqual([false, false])
  }, 60_000)

  test('a list of their own: nothing is deleted, changes stop, and both start again without losing text', async () => {
    await put(here('drafts/a.md'), 'first')
    await until(() => read(there('drafts/a.md')))
    await synced(p.owner, p.guest)
    await skip(p.owner, ['drafts/', '*.psd'])
    expect((await p.owner.list())[0]!.skip).toEqual(['drafts', '*.psd'])
    await put(here('drafts/a.md'), 'only mine')
    await put(here('drafts/b.md'))
    await put(here('logo.psd'))
    await put(there('drafts/guest.md'))
    await settled('own')
    expect(await read(there('drafts/a.md'))).toBe('first')
    expect([existsSync(there('drafts/b.md')), existsSync(there('logo.psd')), existsSync(here('drafts/guest.md'))]).toEqual([false, false, false])

    // Kept when the app starts again
    await p.owner.close()
    p.owner = await w.make('owner')
    expect((await p.owner.list())[0]!.skip).toEqual(['drafts', '*.psd'])

    await skip(p.owner, [])
    await until(() => read(there('logo.psd')))
    await until(() => read(here('drafts/guest.md')))
    await until(async () => await read(there('drafts/a.md')) === 'only mine')
  }, 90_000)

  test('what is typed in such a file is written here, not left to the other computer', async () => {
    await put(here('mine.md'), 'text')
    await until(() => read(there('mine.md')))
    await synced(p.owner, p.guest)
    await skip(p.owner, ['mine.md'])
    await p.owner.editing(here('mine.md'), true)
    await p.owner.editing(here('a.md'), true)
    await until(async () => await p.guest.whoEdits(there('a.md')))
    expect(await p.guest.whoEdits(there('mine.md'))).toBeNull()
    expect(await p.guest.draft(there('mine.md'), 'text', 'text 2')).toBe(false)
  }, 60_000)

  test('a list that cannot be is refused and changes nothing', async () => {
    await skip(p.owner, ['kept'])
    await expect(skip(p.owner, ['*'])).rejects.toThrow('*')
    expect((await p.owner.list())[0]!.skip).toEqual(['kept'])
  }, 30_000)

  test('one list for all folders: also for those shared later, next to the list of each, and kept', async () => {
    await skip(p.owner, ['own'])
    await p.owner.skipEverywhere(['*.raw', 'private/'])
    expect(await p.owner.skippedEverywhere()).toEqual(['*.raw', 'private'])
    expect((await p.owner.list())[0]!.skip).toEqual(['own'])
    for (const file of ['all/a.raw', 'all/private/a.md', 'all/own/a.md']) await put(here(file))
    await settled('all')
    expect(['a.raw', 'private', 'own'].map(name => existsSync(there(`all/${name}`)))).toEqual([false, false, false])

    await p.owner.close()
    p.owner = await w.make('owner')
    expect(await p.owner.skippedEverywhere()).toEqual(['*.raw', 'private'])
    const later = join(w.it.root, 'later')
    await put(join(later, 'b.raw'))
    await put(join(later, 'b.md'))
    await p.guest.join(readInvite(await p.owner.share(later, { me: 'S' }))!, { me: 'Lan', into: join(w.it.root, 'lan/later') })
    await until(() => read(join(w.it.root, 'lan/later/b.md')))
    expect(existsSync(join(w.it.root, 'lan/later/b.raw'))).toBe(false)

    await expect(p.owner.skipEverywhere(['*'])).rejects.toThrow('*')
    expect(await p.owner.skippedEverywhere()).toEqual(['*.raw', 'private'])
    await p.owner.skipEverywhere([])
    await until(() => read(join(w.it.root, 'lan/later/b.raw')))
    await until(() => read(there('all/private/a.md')))
    expect(existsSync(there('all/own'))).toBe(false)
    await p.owner.unshare((await p.owner.list())[1]!.id)
  }, 90_000)

  test('the list for all folders can be made before anything is shared, and starts nothing', async () => {
    const fresh = await w.make('fresh', { port: 23290 })
    await fresh.skipEverywhere(['*.raw'])
    expect((fresh as unknown as { running: unknown }).running).toBeNull()
    await fresh.close()
    expect(await (await w.make('fresh', { port: 23290 })).skippedEverywhere()).toEqual(['*.raw'])
  }, 30_000)

  test('what the system leaves in a folder does not keep it from being deleted', async () => {
    await put(here('old/a.md'))
    await until(() => read(there('old/a.md')))
    await put(there('old/.DS_Store'))
    await synced(p.owner, p.guest)
    await rm(here('old'), { recursive: true })
    await until(() => !existsSync(there('old')))
  }, 60_000)
})

describe.skipIf(!binary)('when things go wrong', () => {
  const w = world(23240)
  let p: Awaited<ReturnType<typeof w.pair>>
  beforeAll(async () => { p = await w.pair() }, 60_000)
  afterAll(w.end, 30_000)
  const answers = (port: number) => new Promise<boolean>(resolve => {
    const socket = connect(port, '127.0.0.1', () => { socket.destroy(); resolve(true) }).on('error', () => resolve(false))
  })

  test('the list of what is never sent comes back, Git does not see it, and node_modules stays whole', async () => {
    const repo = join(w.it.root, 'repo')
    await mkdir(join(repo, 'node_modules/p'), { recursive: true })
    execFileSync('git', ['init', '-q', repo])
    for (const name of ['.env', '.env.local', '.env.example', 'node_modules/p/.env.example']) await writeFile(join(repo, name), 'x')
    const there = join(w.it.root, 'lan/repo')
    await p.guest.join(readInvite(await p.owner.share(repo, { me: 'S' }))!, { me: 'Lan', into: there })
    await until(() => read(join(there, '.env.example')))
    expect(execFileSync('git', ['-C', repo, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' })).not.toMatch(/\.st(ignore|folder)/)
    await rm(join(repo, '.stignore'))
    await until(() => existsSync(join(repo, '.stignore')))
    await writeFile(join(repo, 'later.md'), 'x')
    await until(() => read(join(there, 'later.md')))
    expect((await readdir(there)).sort()).toEqual(['.env.example', '.stfolder', '.stignore', 'later.md'])
  }, 60_000)

  test('with nothing new Syncthing does not count the files again, and what is new is seen', async () => {
    await synced(p.owner, p.guest)
    // The last news comes about 3 seconds after both have everything, and counts as fresh for 2 more
    await Bun.sleep(7000)
    const asked: string[] = []
    const { call } = Client.prototype
    Client.prototype.call = function (this: Client, method: string, path: string, body?: unknown) {
      asked.push(path.split('?')[0]!)
      return call.call(this, method, path, body)
    } as typeof call
    try {
      await Bun.sleep(3000)
      await p.owner.list()
    } finally {
      Client.prototype.call = call
    }
    expect(asked).toContain('events')
    expect(asked).not.toContain('db/completion')

    await p.guest.close()
    await until(async () => !(await p.owner.list())[0]!.people[0]!.connected)
    await writeFile(join(p.here, 'later.md'), 'later')
    await until(async () => (await p.owner.list())[0]!.people[0]!.missing > 0)
    p.guest = await w.make('guest')
    await until(() => read(join(p.there, 'later.md')))
    await synced(p.owner, p.guest)
  }, 90_000)

  test('a folder that was moved is shared again from its new place', async () => {
    const [old, now] = [join(w.it.root, 'repo'), join(w.it.root, 'moved')]
    await rename(old, now)
    await until(async () => (await p.owner.list())[1]!.problem)
    await p.owner.share(now, { me: 'S' })
    await writeFile(join(now, 'after.md'), 'x')
    await p.owner.saved(join(now, 'after.md'))
    await until(() => read(join(w.it.root, 'lan/repo/after.md')))
    expect((await p.owner.list()).length).toBe(2)
  }, 60_000)

  test('joining twice answers the same folder', async () => {
    const link = readInvite(await p.owner.share(p.here, { me: 'S' }))!
    expect(await p.guest.join(link, { me: 'Lan', into: join(w.it.root, 'lan/x') })).toBe((await p.guest.list())[0]!.real!)
  })

  test('the keys of the app are not shared, and neither are chats in a workspace', async () => {
    await expect(p.owner.share(w.it.root, { me: 'S' })).rejects.toThrow('data of the app')
    const folder = join(w.it.root, 'workspace')
    await mkdir(join(folder, 'sessions'), { recursive: true })
    const other = await w.make('other', { port: 23260, appData: () => [join(folder, 'sessions')] })
    await other.share(folder, { me: 'S' })
    expect(await read(join(folder, '.stignore'))).toStartWith('(?i)/sessions\n')
  }, 30_000)

  test('sharing or removing that fails leaves everything as it was', async () => {
    const folder = join(w.it.root, 'fails')
    await mkdir(folder)
    const { client } = (p.owner as unknown as { running: { client: { put: (path: string, body: unknown) => Promise<void> } } }).running
    const put = client.put
    client.put = async () => { throw new Error('busy') }
    await expect(p.owner.share(folder, { me: 'S' })).rejects.toThrow('busy')
    const [share] = await p.owner.list()
    await expect(p.owner.revoke(share!.id, share!.people[0]!.device)).rejects.toThrow('busy')
    client.put = put
    expect((await p.owner.list())[0]!.people).toHaveLength(1)
    expect(await readdir(folder)).toEqual([])
    await p.owner.share(folder, { me: 'S' })
    await p.owner.unshare((await p.owner.list()).at(-1)!.id)
  }, 30_000)

  test('it starts again by itself, also when the first try fails', async () => {
    const inside = p.owner as unknown as { running: { client: { post: (path: string) => Promise<void> } } | null; options: TeamOptions }
    inside.options.binary = '/nowhere'
    await inside.running!.client.post('system/shutdown')
    await until(() => !inside.running)
    await Bun.sleep(1500)
    inside.options.binary = binary
    await until(() => inside.running)
    await synced(p.owner, p.guest)
  }, 60_000)

  test('a copy that cannot go to the trash is tried again; with nothing shared, nothing runs', async () => {
    let fails = 1
    const guest = p.guest as unknown as { options: TeamOptions; running: unknown }
    const { trash } = guest.options
    guest.options.trash = async path => { if (fails-- > 0) throw new Error('in use'); await trash(path) }
    for (const { id } of await p.owner.list()) await p.owner.unshare(id)
    await until(async () => (await p.guest.list()).some(share => share.state === 'revoked' && !share.copy))
    expect(await p.owner.list()).toEqual([])
    // Its people hear it first
    w.it.time += 40_000
    await until(async () => (await p.guest.list()).every(share => share.copy === 'trash'))
    await until(() => !guest.running)
    w.it.time += 31 * 24 * 3600 * 1000
    await until(async () => !(p.owner as unknown as { running: unknown }).running && !await answers(23240))
  }, 60_000)

  test('another port when the usual one is taken', async () => {
    const taken = createServer().listen(23250, '0.0.0.0')
    const folder = join(w.it.root, 'port')
    await mkdir(folder)
    const team = await w.make('second', { port: 23250 })
    expect(readInvite(await team.share(folder, { me: 'S' }))!.addresses).toEqual(['tcp://127.0.0.1:23251'])
    await until(() => answers(23251))
    taken.close()
  }, 30_000)
})
