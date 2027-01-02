import { useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

/** In the accent color: these tabs decide what the list column shows, and must not look like the tabs on top of it */
const OPEN_TAB = 'data-[state=active]:bg-accent-tint-strong data-[state=active]:text-accent data-[state=active]:shadow-none'

export type SidebarTab = 'home' | 'automation' | 'pages'

/** The tabs among the rows that the arrow keys of the sidebar go through */
export const SIDEBAR_TABS_ID = 'nav:tabs'

/** Home, Automation and Pages, the tabs of the sidebar below New Session. No icons: three names just fit its default width, and the longest gives way below that. */
export function SidebarTabs({ tab, attention, unread, activeTabRef, onFocus, onChange }: {
  tab: SidebarTab
  /** How many runs need the user */
  attention: number
  unread: boolean
  /** Gets the open tab, the one to focus. Must be stable. */
  activeTabRef: (tab: HTMLElement | null) => void
  onFocus: () => void
  /** Also for the open tab: from anywhere in it, a click goes back to its main list */
  onChange: (tab: SidebarTab) => void
}) {
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    activeTabRef(rootRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? null)
    return () => activeTabRef(null)
  }, [tab, activeTabRef])
  // The tabs report no click on the one that is open
  const back = (value: SidebarTab) => value === tab ? {
    onMouseDown: (event: MouseEvent) => { if (event.button === 0 && !event.ctrlKey) onChange(value) },
    onKeyDown: (event: KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') onChange(value) },
  } : undefined
  return (
    // Up and down go on to the rows of the sidebar; its other keys mean something else here (left and right switch tabs)
    <div
      ref={rootRef}
      className="shrink-0 px-2 pb-1.5"
      onFocus={onFocus}
      onKeyDown={event => { if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') event.stopPropagation() }}
    >
      <Tabs value={tab} onValueChange={value => onChange(value as SidebarTab)}>
        <TabsList className="flex w-full">
          <TabsTrigger value="home" {...back('home')} className={cn('shrink-0 flex-auto px-1.5', OPEN_TAB)}>{t('sidebar.home')}</TabsTrigger>
          <TabsTrigger value="automation" {...back('automation')} title={t('sidebar.runs')} className={cn('min-w-0 flex-auto px-1.5', OPEN_TAB)}>
            <span className="truncate">{t('sidebar.runs')}</span>
            {attention > 0
              ? <span title={t('runs.failedNotification')} className="text-destructive tabular-nums">{attention}</span>
              : unread && <span role="img" aria-label={t('runs.unread')} title={t('runs.unread')} className="size-1.5 shrink-0 rounded-full bg-accent-solid" />}
          </TabsTrigger>
          <TabsTrigger value="pages" {...back('pages')} className={cn('shrink-0 flex-auto px-1.5', OPEN_TAB)}>{t('sidebar.pages')}</TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  )
}
