import { load, JSON_SCHEMA } from 'js-yaml'

export interface Note {
  /** Null when there are none, or they cannot be read: `raw` then has them */
  properties: Array<[name: string, value: unknown]> | null
  raw: string
  /** With `\n` between its lines, whatever the file has */
  body: string
}

const withPlainLines = (text: string) => text.replaceAll('\r\n', '\n')

/** A note's properties (the YAML between `---` lines at its top) and the rest. */
export function splitNote(text: string): Note {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?:(?<=\n)|\r?\n)---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!match) return { properties: null, raw: '', body: withPlainLines(text) }
  const raw = match[1]!
  const body = withPlainLines(text.slice(match[0].length))
  try {
    // The JSON schema leaves dates as they are written
    const data = load(raw, { schema: JSON_SCHEMA })
    if (data === null || data === undefined) return { properties: null, raw: '', body }
    if (typeof data === 'object' && !Array.isArray(data)) return { properties: Object.entries(data), raw, body }
  } catch {
    // Shown as written
  }
  return { properties: null, raw, body }
}
