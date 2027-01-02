/** The folders of the checklist in one line, however many there are: those that do not fit are in a menu. */

import * as React from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { DropdownMenu, DropdownMenuTrigger, StyledDropdownMenuContent, StyledDropdownMenuItem } from '@/components/ui/styled-dropdown'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { countToDo, type FolderTasks } from './arrange'
import { ALL } from './Lists'

const tab = 'h-6 max-w-32 shrink-0 gap-1 px-1.5 text-label-sm font-normal text-tertiary data-[state=active]:bg-fill-hover data-[state=active]:text-foreground data-[state=active]:shadow-none'

/** How many tabs are in the first line. The others wrap below it, out of sight. */
function useFitting(tabs: string) {
  const box = React.useRef<HTMLDivElement>(null)
  const [fitting, setFitting] = React.useState(Infinity)
  React.useLayoutEffect(() => {
    const element = box.current?.querySelector('[role=tablist]')
    if (!element) return
    const measure = () => {
      const all = Array.from(element.children) as HTMLElement[]
      const first = all.findIndex(child => child.offsetTop > all[0]!.offsetTop)
      setFitting(first < 0 ? Infinity : first)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [tabs])
  return [box, fitting] as const
}

export function FolderBar({ folders, shown, onShow }: { folders: FolderTasks[]; shown: FolderTasks | undefined; onShow: (folder: string | undefined) => void }) {
  const { t } = useTranslation()
  const choices = [
    { value: ALL, name: t('sonjjNoteTasks.all'), count: 0 },
    ...folders.map(({ folder, name, recent }) => ({ value: folder, name, count: countToDo(recent) })),
  ]
  const active = shown?.folder ?? ALL
  const [box, fitting] = useFitting(JSON.stringify([choices, active]))
  // The one that is shown has to be seen. It only moves when it would not fit in its own place
  const [moved, setMoved] = React.useState<string | null>(null)
  const place = choices.findIndex(({ value }) => value === (moved === active ? moved : ''))
  const tabs = place > 0 ? [choices[0]!, choices[place]!, ...choices.filter((_, i) => i > 0 && i !== place)] : choices
  const pick = (value: string, fromMenu: boolean) => {
    if (fromMenu) setMoved(value)
    onShow(value === ALL ? undefined : value)
  }
  const isOut = tabs.findIndex(({ value }) => value === active) >= fitting
  React.useLayoutEffect(() => { if (isOut) setMoved(active) }, [isOut, active])

  return (
    <div className="flex items-start pb-0.5 pl-2 pr-1">
      <div ref={box} className="min-w-0 flex-1">
        <Tabs value={active} onValueChange={value => pick(value, false)}>
          <TabsList aria-label={t('sonjjNoteTasks.folder')} className="relative flex h-6 flex-wrap justify-start gap-0 overflow-hidden bg-transparent p-0">
            {tabs.map(({ value, name, count }, i) => (
              <TabsTrigger key={value} value={value} title={name} className={cn(tab, i >= fitting && 'invisible')}>
                <span className="truncate">{name}</span>{count > 0 && <span className="shrink-0 text-tertiary tabular-nums">{count}</span>}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      {fitting < tabs.length && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title={t('sonjjNoteTasks.folder')}
              className="flex h-6 shrink-0 items-center gap-0.5 rounded-sm px-1 text-label-sm text-tertiary tabular-nums outline-none hover:bg-fill-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring data-[state=open]:bg-fill-hover"
            >
              +{tabs.length - fitting}<ChevronDown aria-hidden className="size-3" />
            </button>
          </DropdownMenuTrigger>
          <StyledDropdownMenuContent align="end" className="max-h-80 max-w-64 overflow-y-auto">
            {choices.map(({ value, name, count }) => (
              <StyledDropdownMenuItem key={value} onClick={() => pick(value, true)}>
                <Check aria-hidden className={cn('size-3.5', value !== active && 'invisible')} />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {count > 0 && <span className="shrink-0 text-tertiary tabular-nums">{count}</span>}
              </StyledDropdownMenuItem>
            ))}
          </StyledDropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}
