/** What stands above the tasks of a note: the day or the week it is about, else its name. */

import { noteDateOf } from '@craft-agent/shared/sonjj/note-tasks/note-date'

type Translate = (key: string, values?: Record<string, unknown>) => string

/** `today` as `2026-12-28`, where the user is */
export function noteHeading(file: string, today: string, locale: string, t: Translate): { title: string; detail: string } {
  const at = (day: string) => new Date(`${day}T00:00:00Z`)
  const short = (day: string) => new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', timeZone: 'UTC', ...(day.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }),
  }).format(at(day))

  const date = noteDateOf(file)
  if (!date) {
    const folders = file.split('/').slice(1)
    return { title: folders.pop()!.replace(/\.[^.]+$/, ''), detail: folders.join('/') }
  }
  if ('week' in date) return { title: `${t('sonjjNoteTasks.week', { week: date.week })} · ${short(date.from)} – ${short(date.to)}`, detail: date.rest }
  const daysAgo = (at(today).getTime() - at(date.day).getTime()) / (24 * 60 * 60_000)
  const name = daysAgo === 0 ? t('sonjjNoteTasks.today')
    : daysAgo === 1 ? t('sonjjNoteTasks.yesterday')
    : new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(at(date.day))
  return { title: `${name} · ${short(date.day)}`, detail: date.rest }
}
