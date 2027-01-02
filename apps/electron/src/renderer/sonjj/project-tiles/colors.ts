import { workspaceAvatarBackground } from '@/components/ui/workspace-avatar-color'

export interface TileColors {
  background: string
  /** Of the initial on it */
  text: 'black' | 'white'
}

/** Whichever can be read better on a color the user picked. */
export function textOn(color: string): TileColors['text'] {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())?.[1]
  if (!hex) return 'white'
  const parts = hex.length === 3 ? [...hex].map(digit => digit + digit) : hex.match(/../g)!
  const [r, g, b] = parts.map(part => {
    const c = parseInt(part, 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  // Where black and white have the same contrast
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? 'black' : 'white'
}

/**
 * The color of each project: the one in its settings, or one of its own. Those go by age, so that a new project
 * changes no other; steps of the golden angle keep neighbours far apart in hue.
 */
export function tileColors(projects: readonly { id: string; color?: string; createdAt: number }[]): Map<string, TileColors> {
  const byAge = [...projects].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
  return new Map(byAge.map(({ id, color }, index) => [id, color
    ? { background: color, text: textOn(color) }
    : { background: workspaceAvatarBackground(Math.round(index * 137.5 + 210) % 360), text: 'white' }]))
}
