/** The properties of a note, and changing one without touching the rest of its YAML. */

import { dump, JSON_SCHEMA, load } from 'js-yaml'

export type Scalar = string | number | boolean | null

export interface Property {
  name: string
  value: unknown
  /** A number is shown as written: 1.10, not 1.1 */
  written: string
  /** Its lines in the YAML, with the last line end. Null when only the YAML itself can change it. */
  lines: { from: number; to: number } | null
}

const COMMENT = /(^|\s)#/

const isScalar = (value: unknown): value is Scalar => value === null || ['string', 'number', 'boolean'].includes(typeof value)
const isPlain = (value: unknown) => (isScalar(value) || (Array.isArray(value) && value.every(isScalar))) && !JSON.stringify(value).includes('\\n')

/** Where each top-level name starts and ends. */
function blocksIn(yaml: string): Array<{ from: number; to: number }> {
  const blocks: Array<{ from: number; to: number }> = []
  let at = 0
  for (const line of yaml.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const end = at + line.length
    const text = line.trimEnd()
    // Comments and empty lines between names belong to none
    if (text && !text.startsWith('#')) {
      if (blocks.length === 0 || !/^(\s|-(\s|$)|[\]}])/.test(text)) blocks.push({ from: at, to: end })
      else blocks.at(-1)!.to = end
    }
    at = end
  }
  return blocks
}

/** Null when it is not a list of names with values. The JSON schema leaves dates as they are written. */
export function readProperties(yaml: string): Property[] | null {
  let data: unknown
  try {
    data = load(yaml, { schema: JSON_SCHEMA }) ?? {}
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null
  const places = new Map<string, { from: number; to: number }>()
  for (const block of blocksIn(yaml)) {
    try {
      const alone = load(yaml.slice(block.from, block.to), { schema: JSON_SCHEMA }) as Record<string, unknown>
      const names = Object.keys(alone)
      if (names.length === 1) places.set(names[0]!, block)
    } catch {
      // Needs the rest of the YAML, so not to be changed alone
    }
  }
  return Object.entries(data).map(([name, value]) => {
    const place = places.get(name)
    const text = place ? yaml.slice(place.from, place.to) : ''
    // A comment, an anchor or a tag would be lost
    const rewritable = place && isPlain(value) && !/(^|\s)[&*!]\S/.test(text.replace(/"[^"\n]*"|'[^'\n]*'/g, '')) &&
      (!COMMENT.test(text) || COMMENT.test(JSON.stringify(value)))
    const written = typeof value === 'number' ? text.slice(text.indexOf(':') + 1).trim() : ''
    return { name, value, written: written || String(value ?? ''), lines: rewritable ? place : null }
  })
}

/** The YAML lines for a property, written the way `before` was. */
export function propertyLines(name: string, value: Scalar | Scalar[], before = ''): string {
  if (value === null) return `${dump({ [name]: 0 }, { schema: JSON_SCHEMA, lineWidth: -1 }).replace(/0\n$/, '').trimEnd()}\n`
  return dump({ [name]: value }, {
    schema: JSON_SCHEMA,
    lineWidth: -1,
    flowLevel: /:\s*\[/.test(before.split('\n')[0]!) && !(Array.isArray(value) && before.includes('[]')) ? 1 : -1,
    noArrayIndent: /^-/m.test(before),
  })
}

/** What typed text means where no kind of value is set yet: a number, true, a list, else text. */
export function valueOf(typed: string): Scalar | Scalar[] {
  const text = typed.trim()
  if (!text) return null
  try {
    const value = load(text, { schema: JSON_SCHEMA })
    if (isScalar(value) || (Array.isArray(value) && value.every(isScalar))) return value as Scalar | Scalar[]
  } catch {
    // Text then
  }
  return text
}
