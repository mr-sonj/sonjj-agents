/** Which properties the notes in a folder have, for choosing what a list shows. */

import { propertiesOf } from '@craft-agent/shared/sonjj/file-lists/properties'
import { noteTexts } from '../files/notes'
import { walk } from '../files/walk'

const MAX_NOTES = 500
const MAX_NAMES = 30

/** Those most notes have first. The description is always shown, so it is not among them. */
export async function noteProperties(folder: string, deep: boolean, maxBytes: number, mayRead: (path: string) => Promise<boolean>): Promise<string[]> {
  const files = (await walk(folder)).filter(file => deep || !file.slice(1).includes('/'))
  const counts = new Map<string, number>()
  let read = 0
  for await (const { text } of noteTexts(folder, files, maxBytes, mayRead)) {
    for (const name of propertiesOf(text).keys()) if (name !== 'description' && !/[,|]|-->/.test(name)) counts.set(name, (counts.get(name) ?? 0) + 1)
    if (++read >= MAX_NOTES) break
  }
  return [...counts].sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1)).slice(0, MAX_NAMES).map(([name]) => name)
}
