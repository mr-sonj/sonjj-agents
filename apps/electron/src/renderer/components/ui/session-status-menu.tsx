import * as React from 'react'
import { useTranslation } from "react-i18next"
import type { TFunction } from 'i18next'
import { Command as CommandPrimitive } from 'cmdk'
import { Archive, ArchiveRestore, Ban } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  type SessionStatusId,
  type SessionStatus,
  getStateIcon,
  getStateColor,
  getStatusIconStyle,
} from '@/config/session-status-config'

// Re-export types for backwards compatibility
export { type SessionStatusId, type SessionStatus, getStateIcon, getStateColor }

// ============================================================================
// Shared Styles: the menu material (floating surface, 30px rows, fill states)
// ============================================================================

const MENU_CONTAINER_STYLE = 'popover-styled min-w-[180px] overflow-hidden'
const MENU_LIST_STYLE = 'max-h-[240px] overflow-y-auto p-1 [&_[cmdk-list-sizer]]:space-y-px'
const MENU_ITEM_STYLE = 'flex min-h-row-menu cursor-pointer select-none items-center gap-2 rounded-md px-2 pr-3 text-label'
const MENU_SEPARATOR_STYLE = 'bg-separator -mx-1 my-1 h-px'

// ============================================================================
// StateItemContent - Shared item rendering
// ============================================================================

const DEFAULT_STATUS_IDS = new Set(['backlog', 'todo', 'needs-review', 'done', 'cancelled'])

/** A status's display name: built-in statuses are translated, custom ones keep their configured label. */
export function statusDisplayLabel(state: SessionStatus, t: TFunction): string {
  return DEFAULT_STATUS_IDS.has(state.id) ? t(`status.${state.id}`, state.label) : state.label
}

function StateItemContent({ state }: { state: SessionStatus }) {
  const { t } = useTranslation()
  const label = statusDisplayLabel(state, t)
  return (
    <>
      <span className="shrink-0 flex items-center" style={getStatusIconStyle(state)}>
        {state.icon}
      </span>
      <div className="flex-1 min-w-0">{label}</div>
    </>
  )
}

// ============================================================================
// SessionStatusMenu Component - For selecting/changing a session's state
// ============================================================================

export interface SessionStatusMenuProps {
  states?: SessionStatus[]
  activeState: SessionStatusId
  onSelect: (stateId: SessionStatusId) => void
  /** Whether the session is currently archived */
  isArchived?: boolean
  /** Archive action - shows Archive item at bottom when provided and not archived */
  onArchive?: () => void
  /** Unarchive action - shows Unarchive item at bottom when provided and archived */
  onUnarchive?: () => void
  /** Clear action - shows a "clear" item at bottom (e.g. "No status change") when provided */
  onClear?: () => void
  /** Label for the clear item. Defaults to "Clear". */
  clearLabel?: string
  /** Icon for the clear item. Defaults to a "ban" sign. */
  clearIcon?: React.ReactNode
  className?: string
}

export function SessionStatusMenu({
  states = [],
  activeState,
  onSelect,
  isArchived,
  onArchive,
  onUnarchive,
  onClear,
  clearLabel,
  clearIcon,
  className,
}: SessionStatusMenuProps) {
  const { t } = useTranslation()
  const [filter, setFilter] = React.useState('')
  const inputRef = React.useRef<HTMLInputElement>(null)

  // Focus input when menu opens
  React.useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus()
    }, 0)
    return () => clearTimeout(timer)
  }, [])

  // Find default value - prefer active state, otherwise first item
  const defaultValue = activeState || states[0]?.id

  return (
    <CommandPrimitive
      label={t('status.filterStatuses')}
      className={cn(MENU_CONTAINER_STYLE, className)}
      defaultValue={defaultValue}
    >
      <div className="border-b border-subtle px-3 py-2">
        <CommandPrimitive.Input
          ref={inputRef}
          value={filter}
          onValueChange={setFilter}
          placeholder={t("status.filterStatuses")}
          className="w-full bg-transparent text-label outline-none placeholder:text-tertiary"
        />
      </div>
      <CommandPrimitive.List className={MENU_LIST_STYLE}>
        <CommandPrimitive.Empty className="py-3 text-center text-label text-tertiary">
          {t('chat.noResults')}
        </CommandPrimitive.Empty>
        {states.map((state) => {
          const isActive = activeState === state.id
          return (
            <CommandPrimitive.Item
              key={state.id}
              value={state.label}
              onSelect={() => onSelect(state.id)}
              className={cn(
                MENU_ITEM_STYLE,
                'outline-none',
                isActive ? 'bg-fill-selected' : 'data-[selected=true]:bg-fill-hover'
              )}
            >
              <StateItemContent state={state} />
            </CommandPrimitive.Item>
          )
        })}
        {/* Clear item - only shown when handler provided and no filter active */}
        {!filter && onClear && (
          <>
            <div className={MENU_SEPARATOR_STYLE} />
            <CommandPrimitive.Item
              value="clear-status"
              onSelect={() => onClear()}
              className={cn(
                MENU_ITEM_STYLE,
                'outline-none',
                !activeState ? 'bg-fill-selected' : 'data-[selected=true]:bg-fill-hover'
              )}
            >
              <span className="shrink-0 flex items-center text-secondary">
                {clearIcon ?? <Ban className="w-3.5 h-3.5" />}
              </span>
              <div className="flex-1 min-w-0">{clearLabel ?? t('common.clear')}</div>
            </CommandPrimitive.Item>
          </>
        )}
        {/* Archive/Unarchive item - only shown when handler provided and no filter active */}
        {!filter && (isArchived ? onUnarchive : onArchive) && (
          <>
            <div className={MENU_SEPARATOR_STYLE} />
            <CommandPrimitive.Item
              value={isArchived ? "unarchive" : "archive"}
              onSelect={() => isArchived ? onUnarchive?.() : onArchive?.()}
              className={cn(
                MENU_ITEM_STYLE,
                'outline-none',
                'data-[selected=true]:bg-fill-hover'
              )}
            >
              <span className="shrink-0 flex items-center text-secondary">
                {isArchived ? <ArchiveRestore className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
              </span>
              <div className="flex-1 min-w-0">{isArchived ? t('sessionMenu.unarchive') : t('sessionMenu.archive')}</div>
            </CommandPrimitive.Item>
          </>
        )}
      </CommandPrimitive.List>
    </CommandPrimitive>
  )
}
