/** A note's properties as a table. With `onChange`, they can be changed in place. */

import * as React from 'react'
import { Code, Pencil, Plus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { valueOf, type Property, type Scalar } from './properties'
import { tagUrl } from './tags'
import { findWikiLinks, wikiLinkUrl } from './wiki-links'

export interface PropertyChanges {
  /** `null` empties it */
  set: (name: string, value: Scalar | Scalar[]) => void
  add: (name: string) => void
  remove: (name: string) => void
  editYaml: () => void
}

interface Props {
  properties: Property[]
  onFollowLink: (url: string) => void
  changes?: PropertyChanges
}

const asText = (value: unknown): string => value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')

/** The link a value is, if it is nothing else. */
function linkOf(value: unknown): { url: string; label: string } | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  const [link] = findWikiLinks(text)
  if (link && link.from === 0 && link.to === text.length) return { url: wikiLinkUrl(link), label: link.label }
  return /^https?:\/\/\S+$/i.test(text) ? { url: text, label: text } : null
}

const isTags = (name: string) => /^tags?$/i.test(name)

function Value({ value, isTag, onFollowLink }: { value: unknown; isTag?: boolean; onFollowLink: (url: string) => void }) {
  const link = isTag && asText(value) ? { url: tagUrl(asText(value)), label: asText(value) } : linkOf(value)
  if (!link) return <>{asText(value)}</>
  return <button type="button" className="max-w-full truncate text-accent hover:underline" onClick={() => onFollowLink(link.url)}>{link.label}</button>
}

/** Text that is handed on when it is done, not with every key. */
function TextField({ text, type = 'text', label, autoFocus, placeholder, onDone, onBackspace, className }: {
  text: string
  type?: 'text' | 'date'
  label: string
  autoFocus?: boolean
  placeholder?: string
  onDone: (text: string) => void
  onBackspace?: () => void
  className?: string
}) {
  const [typed, setTyped] = React.useState(text)
  React.useEffect(() => setTyped(text), [text])
  // Enter, then leaving the field, is one change
  const handedOn = React.useRef(text)
  React.useEffect(() => { handedOn.current = text }, [text])
  const done = () => {
    if (typed === handedOn.current) return
    handedOn.current = typed
    onDone(typed)
  }
  return (
    <input
      type={type}
      value={typed}
      aria-label={label}
      autoFocus={autoFocus}
      placeholder={placeholder}
      onChange={event => setTyped(event.target.value)}
      onBlur={done}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') done()
        // Before a shortcut such as ⌘W or ⌘S does its work
        else if (event.key === 'Meta' || event.key === 'Control') done()
        else if (event.key === 'Escape') setTyped(text)
        else if (event.key === 'Backspace' && !typed) onBackspace?.()
      }}
      className={cn('min-w-0 rounded-sm bg-transparent px-1 outline-none placeholder:text-tertiary hover:bg-fill-hover focus:bg-fill-hover', className)}
    />
  )
}

function ListField({ name, items, onSet, onFollowLink }: { name: string; items: Scalar[]; onSet: (items: Scalar[]) => void; onFollowLink: (url: string) => void }) {
  const { t } = useTranslation()
  // A new field for each item added, empty and ready for the next
  const [added, setAdded] = React.useState(0)
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
      {items.map((item, i) => (
        <span key={i} className="flex max-w-full items-center gap-0.5 rounded-full bg-fill-selected py-px pl-2 pr-1">
          <span className="min-w-0 truncate"><Value value={item} isTag={isTags(name)} onFollowLink={onFollowLink} /></span>
          <button type="button" aria-label={t('common.remove')} onClick={() => onSet(items.filter((_, at) => at !== i))} className="text-tertiary hover:text-foreground"><X className="size-3" /></button>
        </span>
      ))}
      <TextField
        key={`new-${added}`}
        text=""
        label={name}
        placeholder="+"
        autoFocus={added > 0}
        className="w-16 flex-1"
        onBackspace={() => { if (items.length > 0) onSet(items.slice(0, -1)) }}
        onDone={typed => {
          if (!typed.trim()) return
          setAdded(added + 1)
          onSet([...items, typed.trim()])
        }}
      />
    </div>
  )
}

function Field({ property: { name, value, written }, onSet, onFollowLink }: { property: Property; onSet: (value: Scalar | Scalar[]) => void; onFollowLink: (url: string) => void }) {
  const { t } = useTranslation()
  const [editing, setEditing] = React.useState(false)
  if (Array.isArray(value)) return <ListField name={name} items={value as Scalar[]} onSet={onSet} onFollowLink={onFollowLink} />
  if (typeof value === 'boolean') return <input type="checkbox" checked={value} aria-label={name} onChange={event => onSet(event.target.checked)} className="ml-1 accent-accent" />
  if (linkOf(value) && !editing) {
    return (
      <>
        <span className="min-w-0 truncate px-1"><Value value={value} onFollowLink={onFollowLink} /></span>
        <button type="button" aria-label={t('sonjjFiles.edit')} onClick={() => setEditing(true)} className="shrink-0 text-tertiary opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"><Pencil className="size-3" /></button>
      </>
    )
  }
  return (
    <span className="flex min-w-0 flex-1" onBlur={() => setEditing(false)}>
      <TextField
        text={written}
        type={typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? 'date' : 'text'}
        label={name}
        autoFocus={editing}
        className="flex-1"
        // Text stays text, even when it looks like a number
        onDone={typed => onSet(typeof value === 'string' ? typed || null : valueOf(typed))}
      />
    </span>
  )
}

export function AddProperty({ taken, onAdd }: { taken: string[]; onAdd: (name: string) => void }) {
  const { t } = useTranslation()
  const [adding, setAdding] = React.useState(false)
  if (!adding) return <button type="button" onClick={() => setAdding(true)} className="flex items-center gap-1 font-sans text-label-sm text-tertiary hover:text-foreground"><Plus className="size-3" />{t('sonjjFiles.addProperty')}</button>
  return (
    <span className="font-sans text-label-sm" onBlur={() => setAdding(false)}><TextField
      text=""
      autoFocus
      label={t('sonjjFiles.addProperty')}
      placeholder={t('sonjjFiles.propertyName')}
      className="w-40"
      onDone={typed => {
        setAdding(false)
        const name = typed.trim()
        if (name && !taken.includes(name)) onAdd(name)
      }}
    /></span>
  )
}

export function PropertiesTable({ properties, onFollowLink, changes }: Props) {
  const { t } = useTranslation()
  if (!changes && properties.length === 0) return null
  return (
    <div className="mb-4 rounded-lg border border-subtle px-3 py-2 font-sans text-label-sm">
      {properties.map(property => (
        <div key={property.name} className="group flex min-h-6 items-center gap-2">
          <span title={property.name} className="w-28 shrink-0 truncate text-tertiary">{property.name}</span>
          <div className="flex min-w-0 flex-1 items-center gap-2 text-secondary">
            {changes && property.lines
              ? <Field property={property} onSet={value => changes.set(property.name, value)} onFollowLink={onFollowLink} />
              : Array.isArray(property.value)
                ? <div className="flex min-w-0 flex-wrap gap-1 px-1">{property.value.map((item, i) => <span key={i} className="max-w-full truncate rounded-full bg-fill-selected px-2 py-px"><Value value={item} isTag={isTags(property.name)} onFollowLink={onFollowLink} /></span>)}</div>
                : <span className="min-w-0 px-1 [overflow-wrap:anywhere]"><Value value={property.value !== null && typeof property.value === 'object' ? property.value : property.written} onFollowLink={onFollowLink} /></span>}
          </div>
          {changes && property.lines && (
            <button type="button" aria-label={t('common.remove')} onClick={() => changes.remove(property.name)} className="shrink-0 text-tertiary opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"><X className="size-3" /></button>
          )}
        </div>
      ))}
      {changes && (
        <div className="flex min-h-6 items-center justify-between text-tertiary">
          <AddProperty taken={properties.map(property => property.name)} onAdd={changes.add} />
          <button type="button" title={t('sonjjFiles.editYaml')} aria-label={t('sonjjFiles.editYaml')} onClick={changes.editYaml} className="hover:text-foreground"><Code className="size-3.5" /></button>
        </div>
      )}
    </div>
  )
}
