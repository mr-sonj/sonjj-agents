import { expect, test } from 'bun:test'
import type { FilesApi } from './api'
import { listLine } from './list-line'
import { OpenFile } from './open-file'

const FIRST = '<!-- file-list: docs -->'
const LIST = `${FIRST}\n- [a](docs/a.md)\n<!-- /file-list -->`

for (const isShared of [false, true]) {
  test(`typing goes on below a list while the server writes it${isShared ? ', in a shared folder' : ''}`, async () => {
    let disk = { text: '# R\n', version: '1' }
    const api = (async (op: string, request: { text: string; version: string }) => {
      if (op === 'read') return disk
      if (op !== 'write') return false
      if (request.version !== disk.version) return { conflict: true }
      disk = { text: request.text, version: `${Number(disk.version) + 1}` }
      return { version: disk.version }
    }) as unknown as FilesApi
    const file = new OpenFile('/r/AGENTS.md', disk.text, disk.version, api, 60_000, () => isShared)
    file.edit(`# R\n${FIRST}`)
    expect(await file.save()).toBe(true)
    disk = { text: `# R\n${LIST}`, version: '9' }
    file.edit(`# R\n${FIRST}\nnext words`)
    await file.seenOnDisk('9')
    expect(file.state.problem).toBeNull()
    expect(await file.save()).toBe(true)
    expect(disk.text).toBe(`# R\n${LIST}\nnext words`)
    file.close()
  })
}

test('the line for what was chosen', () => {
  expect(listLine('docs', false, [])).toBe(FIRST)
  expect(listLine('docs', true, ['status', 'owner'])).toBe('<!-- file-list: docs/** | status, owner -->')
  expect(listLine('.', true, [])).toBe('<!-- file-list: ** -->')
})
