import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { hasForkUpdateFeed, UPDATE_FEED_URL } from '../update-feed'

describe('hasForkUpdateFeed', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'update-feed-')) })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  const feed = (url: string) => writeFileSync(join(dir, 'app-update.yml'),
    `provider: generic\nurl: ${url}\nchannel: latest\nupdaterCacheDirName: '@craft-agentelectron-updater'\n`)

  it('accepts a release build', () => {
    feed(UPDATE_FEED_URL)
    expect(hasForkUpdateFeed(dir)).toBe(true)
  })

  it("refuses Craft's feed, which would install the official app", () => {
    feed('https://thecraftagents.com/electron/latest')
    expect(hasForkUpdateFeed(dir)).toBe(false)
  })

  it('refuses a build without a feed', () => {
    expect(hasForkUpdateFeed(dir)).toBe(false)
  })
})
