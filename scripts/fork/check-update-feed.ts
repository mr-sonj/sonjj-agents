#!/usr/bin/env bun
/**
 * Release check: the packaged app looks for updates at this fork's releases, and the update file
 * published next to the installers describes exactly those installers.
 *
 *   bun run scripts/fork/check-update-feed.ts <version> <app resources dir> <latest*.yml>
 *
 * A wrong hash or file name would leave every installed app unable to update.
 */
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { dirname, join } from 'path'
import { load } from 'js-yaml'

/** Problems found; empty when the feed is right. */
export function checkUpdateFeed(version: string, resourcesDir: string, updateFile: string, homepage: string): string[] {
  const problems: string[] = []
  const app = load(readFileSync(join(resourcesDir, 'app-update.yml'), 'utf8')) as { url?: string; channel?: string }
  const url = `${homepage}/releases/latest/download`
  if (app.url !== url) problems.push(`app-update.yml: url is ${app.url}, expected ${url}`)
  if (app.channel !== 'latest') problems.push(`app-update.yml: channel is ${app.channel}, expected latest`)

  const packaged = JSON.parse(readFileSync(join(resourcesDir, 'app/package.json'), 'utf8')).version
  if (packaged !== version) problems.push(`the app's version is ${packaged}, expected ${version}`)

  const update = load(readFileSync(updateFile, 'utf8')) as { version?: string; files?: Array<{ url: string; sha512: string }> }
  if (update.version !== version) problems.push(`${updateFile}: version is ${update.version}, expected ${version}`)
  if (!update.files?.length) problems.push(`${updateFile}: lists no files`)
  for (const file of update.files ?? []) {
    let data: Buffer
    try {
      data = readFileSync(join(dirname(updateFile), file.url))
    } catch {
      problems.push(`${updateFile}: ${file.url} was not built`)
      continue
    }
    if (createHash('sha512').update(data).digest('base64') !== file.sha512) {
      problems.push(`${updateFile}: sha512 of ${file.url} does not match the file`)
    }
  }
  return problems
}

if (import.meta.main) {
  const [version, resourcesDir, updateFile] = process.argv.slice(2)
  if (!version || !resourcesDir || !updateFile) throw new Error('Usage: check-update-feed.ts <version> <app resources dir> <latest*.yml>')
  const brand = JSON.parse(readFileSync(join(import.meta.dir, '../../branding/brand.json'), 'utf8'))
  const problems = checkUpdateFeed(version, resourcesDir, updateFile, brand.homepage)
  for (const problem of problems) console.error(`::error::${problem}`)
  if (problems.length > 0) process.exit(1)
  console.log(`Update feed OK: ${version}, ${updateFile}`)
}
