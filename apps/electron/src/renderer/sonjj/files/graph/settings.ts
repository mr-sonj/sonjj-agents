/** What the graph shows and how, with the names, ranges and defaults that people know from Obsidian. */

import type { FilesApi } from '../api'

export interface Group { query: string; color: string }

export interface GraphSettings {
  search: string
  tags: boolean
  attachments: boolean
  existingOnly: boolean
  orphans: boolean
  groups: Group[]
  arrows: boolean
  textFade: number
  nodeSize: number
  lineSize: number
  center: number
  repel: number
  link: number
  distance: number
  /** Of the graph around one note */
  depth: number
  incoming: boolean
  outgoing: boolean
  neighborLinks: boolean
}

export const DEFAULTS: GraphSettings = {
  search: '', tags: false, attachments: false, existingOnly: false, orphans: true,
  groups: [],
  arrows: false, textFade: 0, nodeSize: 1, lineSize: 1,
  center: 0.52, repel: 10, link: 1, distance: 250,
  depth: 1, incoming: true, outgoing: true, neighborLinks: false,
}

/** For new groups, in turn; each can be changed */
export const GROUP_COLORS = ['#257de0', '#f47230', '#00b894', '#a882ff', '#e0ac00', '#e05252']

type Known = Record<string, unknown>

/** Only what is of the right kind, the rest as it is by default. */
export function readSettings(from: unknown): GraphSettings {
  const known = (typeof from === 'object' && from ? from : {}) as Known
  const settings = { ...DEFAULTS } as unknown as Known
  for (const [key, standard] of Object.entries(DEFAULTS)) {
    if (key !== 'groups' && typeof known[key] === typeof standard) settings[key] = known[key]
  }
  settings.groups = (Array.isArray(known.groups) ? known.groups : [])
    .filter(group => typeof group?.query === 'string' && /^#[\da-f]{6}$/i.test(group?.color))
  return settings as unknown as GraphSettings
}

/** The settings in `.obsidian/graph.json`. */
export function fromObsidian(text: string): GraphSettings {
  const file = JSON.parse(text) as Known
  const groups = Array.isArray(file.colorGroups) ? file.colorGroups : []
  return readSettings({
    search: file.search, tags: file.showTags, attachments: file.showAttachments, existingOnly: file.hideUnresolved, orphans: file.showOrphans,
    groups: groups.map(group => ({ query: group?.query, color: `#${Number(group?.color?.rgb).toString(16).padStart(6, '0')}` })),
    arrows: file.showArrow, textFade: file.textFadeMultiplier, nodeSize: file.nodeSizeMultiplier, lineSize: file.lineSizeMultiplier,
    center: file.centerStrength, repel: file.repelStrength, link: file.linkStrength, distance: file.linkDistance,
  })
}

const keyOf = (workspaceId: string) => `sonjj-files-graph:${workspaceId}`

export function savedSettings(workspaceId: string): GraphSettings | null {
  try {
    const text = localStorage.getItem(keyOf(workspaceId))
    return text === null ? null : readSettings(JSON.parse(text))
  } catch {
    return null
  }
}

export function saveSettings(workspaceId: string, settings: GraphSettings) {
  try {
    localStorage.setItem(keyOf(workspaceId), JSON.stringify(settings))
  } catch {
    // Full, or not there: they are only not remembered
  }
}

/** Those of Obsidian, for who comes from there. They are only read: what is changed here stays here. */
export async function obsidianSettings(api: FilesApi, root: string): Promise<GraphSettings> {
  try {
    const content = await api('read', { path: `${root}/.obsidian/graph.json` })
    return 'text' in content ? fromObsidian(content.text) : DEFAULTS
  } catch {
    return DEFAULTS
  }
}
