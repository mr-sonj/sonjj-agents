import { describe, expect, it } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { basename, join } from 'path'
import { DOC_REFS } from '../../docs/index.ts'

const GUIDES = join(import.meta.dir, '../../../../../apps/electron/resources/docs')
const REPO = join(import.meta.dir, '../../../../..')
const read = (name: string) => readFileSync(join(GUIDES, name), 'utf-8')

// The guides the agent reads. An update from upstream can bring back advice that is wrong in this app.
describe('agent guides', () => {
  it('has every guide the prompt points at', () => {
    const missing = Object.values(DOC_REFS).filter(ref => ref.endsWith('.md') && !existsSync(join(GUIDES, basename(ref))))
    expect(missing).toEqual([])
  })

  it('does not send the agent to a command that is not here', () => {
    // Once upstream publishes the command, the guides can recommend it again
    expect(existsSync(join(REPO, 'packages/craft-agents-commands'))).toBe(false)
    const lines = readdirSync(GUIDES).filter(name => name !== 'craft-cli.md').flatMap(name =>
      read(name).split('\n').filter(line => /craft-agent (label|source|skill|automation|permission|theme)\b/.test(line)).map(line => `${name}: ${line}`))
    expect(lines).toEqual([])
    expect(read('craft-cli.md')).toContain('Not available in this app')
  })
})
