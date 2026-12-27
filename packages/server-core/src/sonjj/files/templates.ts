/** Today's note, and notes to start others from. Set up as in Obsidian, when the folder is one of its vaults. */

import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import type { FileEntry } from '@craft-agent/shared/sonjj/files/types'
import { isNote } from './notes'
import { walk } from './walk'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** The parts Moment knows. Other letters are written as they are, as the `T` in `YYYY-MM-DDTHH:mm`. */
const TOKEN = /\[([^\]]*)\]|YYYY|YY|Y|y{1,4}|Mo|M{1,4}|DDDo|Do|D{1,4}|do|d{1,4}|e|E|gggg|gg|GGGG|GG|[wW]o|ww?|WW?|Qo|Q|HH?|hh?|kk?|mm?|ss?|S{1,9}|ZZ?|A|a|LTS|LT|L{1,4}|l{1,4}|N+|zz?|X|x/g

const two = (value: number) => String(value).padStart(2, '0')
const ordinal = (value: number) => {
  const ending = Math.floor(value / 10) % 10 === 1 ? 'th' : ['th', 'st', 'nd', 'rd'][value % 10] ?? 'th'
  return `${value}${ending}`
}

/** `wall`: what the user's clock shows, read as UTC. `zone`: as `+07:00`, when it is known */
export interface Now { wall: Date; zone?: string }

/** The user's own time, as `2026-12-27T09:05:00+07:00`. The server may be in another zone. */
export function parseNow(now: string): Now {
  const [, wall, zone] = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)([+-]\d\d:\d\d)?$/.exec(now) ?? []
  const date = new Date(`${wall}Z`)
  if (Number.isNaN(date.getTime())) throw new Error(`Not a time: ${now}`)
  return { wall: date, zone }
}

/** The format as Moment has it, in English. Throws for a part of it that is not supported, rather than write something else. */
export function formatDate(format: string, { wall, zone }: Now): string {
  const [year, month, day, weekday, hours] = [wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate(), wall.getUTCDay(), wall.getUTCHours()]
  const dayOfYear = (date: Date) => Math.floor((date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86_400_000) + 1
  // A week belongs to the year its Thursday is in, or, where it starts on Sunday, its Saturday
  const thursday = new Date(Date.UTC(year, month, day + 4 - (weekday || 7)))
  const saturday = new Date(Date.UTC(year, month, day + 6 - weekday))
  const isoWeek = Math.ceil(dayOfYear(thursday) / 7)
  const week = Math.ceil(dayOfYear(saturday) / 7)
  const [isoYear, weekYear] = [thursday.getUTCFullYear(), saturday.getUTCFullYear()]
  const quarter = Math.floor(month / 3) + 1
  const parts: Record<string, string | number | undefined> = {
    YYYY: year, YY: two(year % 100), Y: year, yyyy: year, yyy: year, yy: year, y: year,
    MMMM: MONTHS[month]!, MMM: MONTHS[month]!.slice(0, 3), MM: two(month + 1), M: month + 1, Mo: ordinal(month + 1),
    DDDD: String(dayOfYear(wall)).padStart(3, '0'), DDD: dayOfYear(wall), DDDo: ordinal(dayOfYear(wall)), DD: two(day), D: day, Do: ordinal(day),
    dddd: DAYS[weekday]!, ddd: DAYS[weekday]!.slice(0, 3), dd: DAYS[weekday]!.slice(0, 2), d: weekday, do: ordinal(weekday), e: weekday, E: weekday || 7,
    GGGG: isoYear, GG: two(isoYear % 100), WW: two(isoWeek), W: isoWeek, Wo: ordinal(isoWeek),
    gggg: weekYear, gg: two(weekYear % 100), ww: two(week), w: week, wo: ordinal(week), Q: quarter, Qo: ordinal(quarter),
    HH: two(hours), H: hours, hh: two(hours % 12 || 12), h: hours % 12 || 12, kk: two(hours || 24), k: hours || 24,
    mm: two(wall.getUTCMinutes()), m: wall.getUTCMinutes(), ss: two(wall.getUTCSeconds()), s: wall.getUTCSeconds(),
    A: hours < 12 ? 'AM' : 'PM', a: hours < 12 ? 'am' : 'pm', Z: zone, ZZ: zone?.replace(':', ''),
  }
  return format.replace(TOKEN, (token, literal: string | undefined) => {
    if (literal !== undefined) return literal
    // The time comes in whole seconds
    const value = /^S/.test(token) ? token.replace(/S/g, '0') : Object.hasOwn(parts, token) ? parts[token] : undefined
    if (value === undefined) throw new Error(`This part of a date format is not supported: ${token}`)
    return String(value)
  })
}

const setting = (value: unknown): string => typeof value === 'string' ? value.trim() : ''

async function settings(root: string, name: string): Promise<Record<string, unknown>> {
  try {
    const found = JSON.parse(await readFile(join(root, '.obsidian', name), 'utf8'))
    return found && typeof found === 'object' ? found : {}
  } catch {
    return {}
  }
}

/** A template with its places filled in. `title`: of the note it goes into. */
export async function fillTemplate(root: string, text: string, title: string, now: Now): Promise<string> {
  const { dateFormat, timeFormat } = await settings(root, 'templates.json')
  return text.replace(/\{\{\s*(title|date|time)\s*(?::([^}]+))?\}\}/gi, (_, name: string, format?: string) => {
    const kind = name.toLowerCase()
    if (kind === 'title') return title
    return formatDate(format?.trim() || (kind === 'date' ? setting(dateFormat) || 'YYYY-MM-DD' : setting(timeFormat) || 'HH:mm'), now)
  })
}

export async function listTemplates(root: string, shown?: string[]): Promise<FileEntry[]> {
  const set = setting((await settings(root, 'templates.json')).folder).replace(/^\/+|\/+$/g, '')
  const folder = `/${set || 'templates'}/`.toLowerCase()
  return (await walk(root, shown))
    .filter(path => isNote(path) && path.toLowerCase().startsWith(folder))
    .map((path): FileEntry => ({ name: posix.basename(path).replace(/\.\w+$/, ''), path: join(root, path), kind: 'file' }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The path of today's note, which is made when it is not there. `allowed` throws for a path the app may not use. */
export async function dailyNote(root: string, now: Now, allowed: (path: string) => Promise<string>): Promise<string> {
  const { folder, format, template } = await settings(root, 'daily-notes.json')
  const path = await allowed(join(root, setting(folder), `${formatDate(setting(format) || 'YYYY-MM-DD', now)}.md`))
  if (await stat(path).catch(() => null)) return path
  let text = ''
  const from = setting(template)
  if (from) {
    const source = await allowed(join(root, /\.md$/i.test(from) ? from : `${from}.md`))
    text = await fillTemplate(root, await readFile(source, 'utf8'), posix.basename(path.replaceAll('\\', '/'), '.md'), now)
  }
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text, { flag: 'wx' }).catch(error => {
    // Made meanwhile
    if (error.code !== 'EEXIST') throw error
  })
  return path
}
