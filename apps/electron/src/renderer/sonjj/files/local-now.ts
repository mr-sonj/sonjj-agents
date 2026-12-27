/** The time here and its zone, as `2026-12-27T09:05:00+07:00`: the server may be in another one. */
export function localNow(now = new Date()): string {
  const ahead = -now.getTimezoneOffset()
  const two = (value: number) => String(Math.floor(value)).padStart(2, '0')
  const zone = `${ahead < 0 ? '-' : '+'}${two(Math.abs(ahead) / 60)}:${two(Math.abs(ahead) % 60)}`
  return new Date(now.getTime() + ahead * 60_000).toISOString().slice(0, 19) + zone
}
