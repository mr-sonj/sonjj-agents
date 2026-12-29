import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getBrowserToolEnabled } from '../../config/storage.ts'
import { getSystemPrompt } from '../../prompts/system.ts'
import { OPEN_FILES } from './prompt.ts'

test('every agent with the browser is told that it opens files, no other is', () => {
  for (const preset of [undefined, 'coding'] as const) {
    const prompt = getSystemPrompt(undefined, undefined, '/tmp/w', '/tmp/w', undefined, undefined, undefined, undefined, preset)
    expect(prompt.includes(OPEN_FILES)).toBe(getBrowserToolEnabled())
  }
})

test('the guide the app links to has the section', () => {
  const guides = join(import.meta.dir, '../../../../../apps/electron/resources/docs')
  expect(readFileSync(join(guides, 'browser-tools.md'), 'utf-8')).toContain('\n## Showing files\n')
  expect(readFileSync(join(guides, 'app-features.md'), 'utf-8')).toContain('browser-tools.md#showing-files')
})
