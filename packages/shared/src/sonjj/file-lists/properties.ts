/** The properties of a note as text, for showing them in another note. */

import { parse } from 'yaml'

const FRONT = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/

const asText = (value: unknown): string => {
  if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim()
  return Array.isArray(value) ? value.flat(Infinity).map(asText).filter(Boolean).join(', ') : ''
}

/** By name in lower case. Those with nothing in them, or with names of their own in them, are left out. */
export function propertiesOf(text: string): Map<string, string> {
  const found = new Map<string, string>()
  const yaml = FRONT.exec(text)?.[1]
  if (yaml === undefined) return found
  try {
    // Everything stays as it is written: 1.10 is not 1.1
    const data: unknown = parse(yaml, { schema: 'failsafe', logLevel: 'silent' })
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return found
    for (const [name, value] of Object.entries(data)) {
      const shown = asText(value)
      if (shown) found.set(name.toLowerCase(), shown)
    }
  } catch {
    // Not YAML: the note is listed by its name alone
  }
  return found
}
