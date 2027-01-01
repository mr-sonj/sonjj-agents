import { Tooltip, TooltipContent, TooltipTrigger } from '@craft-agent/ui'
import { ContextMenu, ContextMenuTrigger, StyledContextMenuContent } from '@/components/ui/styled-context-menu'
import { ContextMenuProvider } from '@/components/ui/menu-context'
import { SidebarMenu } from '@/components/app-shell/SidebarMenu'
import { isSectionItem, isSeparatorItem, renderIcon, type LinkItem, type SidebarItem } from '@/components/app-shell/LeftSidebar'
import { cn } from '@/lib/utils'

interface SidebarIconsProps {
  /** One icon per row; those after a separator sit at the right end */
  links: SidebarItem[]
  getItemProps?: (id: string) => { tabIndex: number; 'data-focused': boolean; ref: (el: HTMLElement | null) => void }
  /** Left and right go through the icons. Past the last one, the keys of the sidebar apply. */
  onFocusItem?: (id: string) => void
}

/** Rows of the sidebar as one line of icons with their counts. The name is in the tooltip. */
export function SidebarIcons({ links, getItemProps, onFocusItem }: SidebarIconsProps) {
  const ids = links.filter(item => !('type' in item)).map(item => item.id)
  return (
    <nav className="flex items-center gap-0.5 px-2">
      {links.map(item => {
        if (isSeparatorItem(item)) return <div key={item.id} className="flex-1" aria-hidden="true" />
        if (isSectionItem(item)) return null
        return (
          <SidebarIcon
            key={item.id}
            link={item}
            itemProps={getItemProps?.(item.id)}
            onKeyDown={event => {
              const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
              const next = step && ids[ids.indexOf(item.id) + step]
              if (!next || !onFocusItem) return
              event.preventDefault()
              event.stopPropagation()
              onFocusItem(next)
            }}
          />
        )
      })}
    </nav>
  )
}

function SidebarIcon({ link, itemProps, onKeyDown }: {
  link: LinkItem
  itemProps?: ReturnType<NonNullable<SidebarIconsProps['getItemProps']>>
  onKeyDown: React.KeyboardEventHandler
}) {
  const selected = link.variant === 'default'
  const count = link.label !== '0' ? link.label : undefined
  const button = (
    <button
      type="button"
      {...itemProps}
      onClick={link.onClick}
      onKeyDown={onKeyDown}
      aria-label={count ? `${link.title} · ${count}` : link.title}
      aria-current={selected ? 'page' : undefined}
      data-tutorial={link.dataTutorial}
      className={cn(
        'flex h-control shrink-0 items-center justify-center gap-1 rounded-sm -outline-offset-2',
        count ? 'px-1.5' : 'w-control',
        'transition-[background-color,color] duration-micro ease-out-subtle hover:duration-instant',
        selected
          ? 'bg-fill-selected text-foreground'
          : 'text-secondary hover:bg-fill-hover hover:text-foreground data-[state=open]:bg-fill-hover data-[edit-active=true]:bg-fill-hover',
      )}
    >
      {renderIcon({ ...link, iconColor: 'currentColor' })}
      {count && <span className="text-label-sm text-tertiary tabular-nums">{count}</span>}
    </button>
  )
  return (
    <Tooltip>
      {/* The tooltip and the context menu both write data-state, so each has an element of its own */}
      <TooltipTrigger asChild>
        {/* group/section: where the app looks for the row whose menu is open, to put Add Source next to it */}
        <span className="group/section flex">
          {link.contextMenu ? (
            <ContextMenu modal={true}>
              <ContextMenuTrigger asChild>{button}</ContextMenuTrigger>
              <StyledContextMenuContent>
                <ContextMenuProvider><SidebarMenu {...link.contextMenu} /></ContextMenuProvider>
              </StyledContextMenuContent>
            </ContextMenu>
          ) : button}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{link.title}</TooltipContent>
    </Tooltip>
  )
}
