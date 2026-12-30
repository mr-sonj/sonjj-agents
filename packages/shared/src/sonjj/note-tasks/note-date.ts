/** The day or the week a note is about, by its file name: `2026-12-24.md`, `2026-W52.md`. */

export type NoteDate =
  | { day: string; rest: string }
  | { week: number; from: string; to: string; rest: string }

const DAY = 24 * 60 * 60_000
const iso = (time: number) => new Date(time).toISOString().slice(0, 10)

export function noteDate(fileName: string): NoteDate | null {
  const name = fileName.replace(/\.[^.]+$/, '')
  const [, year, month, date, week, rest = ''] = /^(\d{4})-(?:(\d{2})-(\d{2})|W(\d{2}))(?:[-_ ]+(.*))?$/.exec(name) ?? []
  if (!year) return null
  if (!week) {
    const day = `${year}-${month}-${date}`
    const time = Date.parse(`${day}T00:00:00Z`)
    return !Number.isNaN(time) && iso(time) === day ? { day, rest } : null
  }
  // The first ISO week is the one with January 4th, and a week belongs to the year of its Thursday
  const january4 = Date.UTC(Number(year), 0, 4)
  const monday = january4 - ((new Date(january4).getUTCDay() + 6) % 7) * DAY + (Number(week) - 1) * 7 * DAY
  if (Number(week) < 1 || iso(monday + 3 * DAY).slice(0, 4) !== year) return null
  return { week: Number(week), from: iso(monday), to: iso(monday + 6 * DAY), rest }
}

export const noteDateOf = (file: string) => noteDate(file.slice(file.lastIndexOf('/') + 1))

/** Without accents and marks: `Thứ-Hai` and `thu hai` are the same */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The languages of the app, and Vietnamese */
const LOCALES = ['en', 'de', 'es', 'hu', 'ja', 'pl', 'zh-Hans', 'vi']
const WEEKDAYS = new Set(LOCALES.flatMap(locale => (['long', 'short'] as const).flatMap(weekday => {
  const format = new Intl.DateTimeFormat(locale, { weekday, timeZone: 'UTC' })
  return Array.from({ length: 7 }, (_, day) => plain(format.format(day * DAY)))
})))

/** Other ways to write them: `T2`, `Th 2` and `Thứ 2` in Vietnamese (which of them Intl gives depends on its version), `Tues` */
const isWeekday = (name: string) => WEEKDAYS.has(name) || /^(?:t(?:hu?)? ?[2-7]|tues|weds|thur|thurs)$/.test(name)

/** `2026-12-21-new-shop.md` is about one big task, that was written down on this day. Its boxes are the steps. Not so for a week, or a day with its weekday. */
export function isBigTask(file: string): boolean {
  const date = noteDateOf(file)
  return !!date && 'day' in date && !!date.rest && !isWeekday(plain(date.rest))
}

/** As `2026-12-28`; empty for a note without a date. */
export const lastDay = (file: string): string => {
  const date = noteDateOf(file)
  return !date ? '' : 'day' in date ? date.day : date.to
}

/** Newest first; those without a date last, by when they were changed. */
export function compareNotes(a: { file: string; changed: number }, b: { file: string; changed: number }): number {
  const [dayA, dayB] = [lastDay(a.file), lastDay(b.file)]
  if (dayA !== dayB) return dayA < dayB ? 1 : -1
  if (!dayA && a.changed !== b.changed) return b.changed - a.changed
  return a.file < b.file ? -1 : a.file > b.file ? 1 : 0
}
