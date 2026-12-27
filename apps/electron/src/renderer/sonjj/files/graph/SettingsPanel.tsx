/** The settings over the graph, in the sections people know from Obsidian. */

import * as React from 'react'
import { ChevronRight, Plus, RotateCcw, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { DEFAULTS, GROUP_COLORS, type GraphSettings } from './settings'

type Keys<T> = { [K in keyof GraphSettings]: GraphSettings[K] extends T ? K : never }[keyof GraphSettings]

const FIELD = 'h-7 w-full min-w-0 rounded-md border border-subtle bg-transparent px-2 text-label-sm outline-none placeholder:text-tertiary focus-visible:ring-1 focus-visible:ring-ring'

interface Props {
  settings: GraphSettings
  /** The graph is around one note */
  isLocal: boolean
  onChange: (change: Partial<GraphSettings>) => void
  onClose: () => void
}

export function SettingsPanel({ settings, isLocal, onChange, onClose }: Props) {
  const { t } = useTranslation()
  const toggle = (key: Keys<boolean>, label: string) => (
    <label className="flex items-center justify-between gap-2 py-0.5">
      {label}<Switch checked={settings[key]} onCheckedChange={on => onChange({ [key]: on })} />
    </label>
  )
  const slider = (key: Keys<number>, label: string, min: number, max: number, step: number) => (
    <label className="block py-0.5">
      {label}
      <input
        type="range" min={min} max={max} step={step} value={settings[key]}
        onChange={event => onChange({ [key]: Number(event.target.value) })}
        className="block h-5 w-full accent-accent"
      />
    </label>
  )
  const changeGroup = (at: number, change: Partial<GraphSettings['groups'][number]>) =>
    onChange({ groups: settings.groups.map((group, i) => i === at ? { ...group, ...change } : group) })

  return (
    <div role="group" aria-label={t('sonjjFiles.graphSettings')} className="absolute right-2 top-2 z-10 flex max-h-[calc(100%-16px)] w-60 flex-col rounded-lg bg-floating text-label-sm shadow-elev-2">
      <div className="flex shrink-0 justify-end px-1 pt-1">
        <HeaderIconButton icon={<RotateCcw className="h-3.5 w-3.5" />} tooltip={t('sonjjFiles.graphRestore')} onClick={() => onChange(DEFAULTS)} />
        <HeaderIconButton icon={<X className="h-4 w-4" />} tooltip={t('common.close')} onClick={onClose} />
      </div>
      <div className="min-h-0 overflow-y-auto px-3 pb-2">
        <Section title={t('sonjjFiles.graphFilters')} startsOpen>
          {isLocal ? (
            <>
              {slider('depth', `${t('sonjjFiles.graphDepth')}: ${settings.depth}`, 1, 5, 1)}
              {toggle('incoming', t('sonjjFiles.graphIncoming'))}
              {toggle('outgoing', t('sonjjFiles.graphOutgoing'))}
              {toggle('neighborLinks', t('sonjjFiles.graphNeighborLinks'))}
            </>
          ) : (
            <input value={settings.search} onChange={event => onChange({ search: event.target.value })} placeholder={t('sonjjFiles.graphSearch')} aria-label={t('sonjjFiles.graphSearch')} title="path: file: tag: - OR" className={FIELD} />
          )}
          {toggle('tags', t('sonjjFiles.graphTags'))}
          {toggle('attachments', t('sonjjFiles.graphAttachments'))}
          {toggle('existingOnly', t('sonjjFiles.graphExistingOnly'))}
          {!isLocal && toggle('orphans', t('sonjjFiles.graphOrphans'))}
        </Section>
        <Section title={t('sonjjFiles.graphGroups')}>
          {settings.groups.map(({ query, color }, i) => (
            // They have nothing else to be told apart by
            <div key={i} className="flex items-center gap-1 py-0.5">
              <input value={query} autoFocus={query === ''} onChange={event => changeGroup(i, { query: event.target.value })} placeholder={t('sonjjFiles.graphGroupQuery')} aria-label={t('sonjjFiles.graphGroupQuery')} title="path: file: tag: - OR" className={FIELD} />
              <input type="color" value={color} onChange={event => changeGroup(i, { color: event.target.value })} aria-label={t('sonjjFiles.graphColor')} className="size-6 shrink-0 cursor-pointer rounded-full border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-1 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0" />
              <button type="button" aria-label={t('common.remove')} onClick={() => onChange({ groups: settings.groups.filter((_, at) => at !== i) })} className="shrink-0 text-tertiary hover:text-foreground"><X className="size-3.5" /></button>
            </div>
          ))}
          <Button size="sm" variant="secondary" className="mt-1 w-full" onClick={() => onChange({ groups: [...settings.groups, { query: '', color: GROUP_COLORS[settings.groups.length % GROUP_COLORS.length]! }] })}>
            <Plus />{t('sonjjFiles.graphNewGroup')}
          </Button>
        </Section>
        <Section title={t('sonjjFiles.graphDisplay')}>
          {toggle('arrows', t('sonjjFiles.graphArrows'))}
          {slider('textFade', t('sonjjFiles.graphTextFade'), -3, 3, 0.1)}
          {slider('nodeSize', t('sonjjFiles.graphNodeSize'), 0.1, 5, 0.1)}
          {slider('lineSize', t('sonjjFiles.graphLineSize'), 0.1, 5, 0.1)}
        </Section>
        <Section title={t('sonjjFiles.graphForces')}>
          {slider('center', t('sonjjFiles.graphCenterForce'), 0, 1, 0.01)}
          {slider('repel', t('sonjjFiles.graphRepelForce'), 0, 20, 0.1)}
          {slider('link', t('sonjjFiles.graphLinkForce'), 0, 1, 0.01)}
          {slider('distance', t('sonjjFiles.graphLinkDistance'), 30, 500, 1)}
        </Section>
      </div>
    </div>
  )
}

function Section({ title, startsOpen = false, children }: { title: string; startsOpen?: boolean; children: React.ReactNode }) {
  const [isOpen, setIsOpen] = React.useState(startsOpen)
  return (
    <div className="border-t border-subtle py-1 first:border-0">
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className="flex w-full items-center gap-1 py-1 text-left font-medium outline-none focus-visible:ring-1 focus-visible:ring-ring">
        <ChevronRight className={cn('size-3.5 text-tertiary transition-transform duration-micro', isOpen && 'rotate-90')} />{title}
      </button>
      {isOpen && <div className="pb-1 pl-1 text-secondary">{children}</div>}
    </div>
  )
}
