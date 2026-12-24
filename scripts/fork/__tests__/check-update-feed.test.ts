import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { createHash } from 'crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { checkUpdateFeed } from '../check-update-feed'

const HOME = 'https://github.com/example/app'
const VERSION = '1.2.3-mod.4'

describe('checkUpdateFeed', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'check-update-feed-'))
    mkdirSync(join(dir, 'res/app'), { recursive: true })
    writeFileSync(join(dir, 'app.zip'), 'zip')
    build()
  })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  function build({ url = `${HOME}/releases/latest/download`, version = VERSION, content = 'zip', file = 'app.zip' } = {}) {
    writeFileSync(join(dir, 'res/app-update.yml'), `provider: generic\nurl: ${url}\nchannel: latest\n`)
    writeFileSync(join(dir, 'res/app/package.json'), JSON.stringify({ version }))
    const sha512 = createHash('sha512').update(content).digest('base64')
    writeFileSync(join(dir, 'latest-mac.yml'), `version: ${version}\nfiles:\n  - url: ${file}\n    sha512: ${sha512}\n`)
  }
  const check = () => checkUpdateFeed(VERSION, join(dir, 'res'), join(dir, 'latest-mac.yml'), HOME)

  it('passes a consistent release', () => {
    expect(check()).toEqual([])
  })

  it("catches another feed, a version without -mod.<n>, a changed file and a missing one", () => {
    build({ url: 'https://thecraftagents.com/electron/latest' })
    expect(check().join()).toContain('app-update.yml: url')
    build({ version: '1.2.3' })
    expect(check()).toHaveLength(2)
    build({ content: 'signed afterwards' })
    expect(check().join()).toContain('sha512 of app.zip')
    build({ file: 'other.zip' })
    expect(check().join()).toContain('other.zip was not built')
  })
})
