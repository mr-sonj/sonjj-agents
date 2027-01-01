import { useLayoutEffect, useRef } from 'react'
import { Bot, House } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

export type SidebarTab = 'home' | 'automation'

/** The tabs among the rows that the arrow keys of the sidebar go through */
export const SIDEBAR_TABS_ID = 'nav:tabs'

/** Home and Automation, the tabs of the sidebar below New Session. */
export function SidebarTabs({ tab, attention, unread, activeTabRef, onFocus, onChange }: {
  tab: SidebarTab
  /** How many runs need the user */
  attention: number
  unread: boolean
  /** Gets the open tab, the one to focus. Must be stable. */
  activeTabRef: (tab: HTMLElement | null) => void
  onFocus: () => void
  onChange: (tab: SidebarTab) => void
}) {
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    activeTabRef(rootRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? null)
    return () => activeTabRef(null)
  }, [tab, activeTabRef])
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
          <TabsTrigger value="home" className="min-w-0 flex-1 px-1.5"><House /><span className="truncate">{t('sidebar.home')}</span></TabsTrigger>
          <TabsTrigger value="automation" className="min-w-0 flex-1 px-1.5">
            <Bot /><span className="truncate">{t('sidebar.runs')}</span>
            {attention > 0
              ? <span title={t('runs.failedNotification')} className="text-destructive tabular-nums">{attention}</span>
              : unread && <span role="img" aria-label={t('runs.unread')} title={t('runs.unread')} className="size-1.5 shrink-0 rounded-full bg-accent-solid" />}
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  )
}
