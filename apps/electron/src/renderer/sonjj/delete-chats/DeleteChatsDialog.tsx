/** Deleting many chats at once: by status and by when they were last active, or a given set. */

import * as React from 'react'
import { useAtom, useAtomValue, useStore } from 'jotai'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { placeRuns } from '@craft-agent/shared/sonjj/automation-runs'
import { sessionMetaMapAtom, type SessionMeta } from '@/atoms/sessions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { statusDisplayLabel, type SessionStatus } from '@/components/ui/session-status-menu'
import { useRegisterModal } from '@/context/ModalContext'
import { useSessionSelection } from '@/hooks/useSession'
import { cn } from '@/lib/utils'
import { runPlacesAtom } from '@/sonjj/automation-runs/places'
import { getSessionTitle } from '@/utils/session'
import { deleteEach } from './delete-each'
import { AGES, ARCHIVED, bucketOf, filterChats, pickable, runningChats, splitChats, type Age } from './pick-chats'
import { deleteChatsAtom, type DeleteChatsRequest } from './request'

/** Titles shown before "and N more" */
const SHOWN = 100

interface DeleteChatsDialogProps {
  /** Every chat of the workspace, archived ones too */
  chats: SessionMeta[]
  statuses: SessionStatus[]
  onDelete: (sessionId: string, skipConfirmation: boolean) => Promise<boolean>
}

export function DeleteChatsDialog(props: DeleteChatsDialogProps) {
  const [request, setRequest] = useAtom(deleteChatsAtom)
  return request && <OpenDialog {...props} request={request} onClose={() => setRequest(null)} />
}

function Chip({ active, disabled, onClick, children }: { active: boolean; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn('h-7 rounded-md px-2.5 text-label-sm tabular-nums', active ? 'bg-accent-tint text-accent' : 'bg-fill-hover text-secondary hover:text-foreground')}
    >
      {children}
    </button>
  )
}

function OpenDialog({ chats: everyChat, statuses, onDelete, request, onClose }: DeleteChatsDialogProps & { request: DeleteChatsRequest; onClose: () => void }) {
  const { t } = useTranslation()
  const { clearMultiSelect } = useSessionSelection()
  const store = useStore()
  const metaMap = useAtomValue(sessionMetaMapAtom)
  const atWork = React.useMemo(() => runningChats(metaMap), [metaMap])
  const given = 'ids' in request ? request.ids : null
  const status = 'status' in request ? request.status : undefined
  const onlyRuns = 'runs' in request
  const places = useAtomValue(runPlacesAtom)
  // Archived runs too, which the places leave out
  const chats = React.useMemo(() => {
    if (given) return everyChat
    if (!onlyRuns) return pickable(everyChat, places.quiet)
    const { runs } = placeRuns(everyChat, () => false)
    return everyChat.filter(chat => runs.has(chat.id))
  }, [everyChat, given, onlyRuns, places])

  const buckets = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const chat of chats) counts.set(bucketOf(chat), (counts.get(bucketOf(chat)) ?? 0) + 1)
    return [
      { id: '', label: t('status.none') },
      ...statuses.map(state => ({ id: state.id, label: statusDisplayLabel(state, t) })),
      { id: ARCHIVED, label: t('sidebar.archived') },
    ].map(bucket => ({ ...bucket, count: counts.get(bucket.id) ?? 0 }))
  }, [chats, statuses, t])

  // From one status: all of it. From the whole list: old chats first, never everything by default.
  const [picked, setPicked] = React.useState(() => new Set(status !== undefined ? [status] : ['', ...statuses.map(state => state.id)]))
  const [age, setAge] = React.useState<Age>(status !== undefined ? 'any' : 'month')
  const [withFlagged, setWithFlagged] = React.useState('picked' in request && !!request.picked)
  const [progress, setProgress] = React.useState<{ done: number; total: number } | null>(null)
  const busy = progress !== null
  const close = () => { if (!busy) onClose() }
  useRegisterModal(true, close)

  const matching = React.useMemo(() => {
    if (!given) return filterChats(chats, picked, age)
    const ids = new Set(given)
    return chats.filter(chat => ids.has(chat.id))
  }, [chats, given, picked, age])
  const { doomed, flagged, running } = splitChats(matching, withFlagged, atWork)
  const sorted = [...doomed].sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0))

  const toggle = (id: string) => setPicked(prev => {
    const next = new Set(prev)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const remove = async () => {
    const ids = doomed.map(chat => chat.id)
    const { deleted, failed, kept } = await deleteEach(ids, {
      chats: () => store.get(sessionMetaMapAtom),
      onDelete: id => onDelete(id, true),
      onProgress: done => setProgress({ done, total: ids.length }),
    })
    clearMultiSelect()
    onClose()
    // Started running after the dialog had listed them
    const description = kept > 0 ? t('deleteChats.running', { count: kept }) : undefined
    if (failed > 0) toast.error(t('deleteChats.failed', { count: failed }), { description })
    else toast.success(t('deleteChats.deleted', { count: deleted }), { description })
  }

  return (
    <Dialog open onOpenChange={isOpen => !isOpen && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('deleteChats.title')}</DialogTitle>
          <DialogDescription>{t('deleteChats.desc')}</DialogDescription>
        </DialogHeader>

        {!given && (
          <>
            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-label-sm font-medium text-tertiary">{t('sessionMenu.status')}</legend>
              <div className="flex flex-wrap gap-1.5">
                {buckets.map(({ id, label, count }) => (
                  <Chip key={id} active={picked.has(id)} disabled={busy} onClick={() => toggle(id)}>{label} · {count}</Chip>
                ))}
              </div>
            </fieldset>
            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-label-sm font-medium text-tertiary">{t('deleteChats.age')}</legend>
              <div className="flex flex-wrap gap-1.5">
                {AGES.map(id => (
                  <Chip key={id} active={age === id} disabled={busy} onClick={() => setAge(id)}>{t(`deleteChats.age.${id}`)}</Chip>
                ))}
              </div>
            </fieldset>
          </>
        )}

        {sorted.length > 0 ? (
          <ul className="max-h-48 overflow-y-auto rounded-md border border-subtle px-3 py-2 text-label text-secondary">
            {sorted.slice(0, SHOWN).map(chat => <li key={chat.id} className="truncate">{getSessionTitle(chat)}</li>)}
            {sorted.length > SHOWN && <li className="text-tertiary">{t('deleteChats.more', { count: sorted.length - SHOWN })}</li>}
          </ul>
        ) : (
          <p className="text-label text-tertiary">{t('deleteChats.empty')}</p>
        )}

        {flagged > 0 && (
          <label className="flex items-center gap-2.5 text-label text-foreground">
            <input type="checkbox" className="accent-accent" checked={withFlagged} disabled={busy} onChange={e => setWithFlagged(e.target.checked)} />
            {t('deleteChats.flagged', { count: flagged })}
          </label>
        )}
        {running > 0 && <p className="text-label-sm text-tertiary">{t('deleteChats.running', { count: running })}</p>}

        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>{t('common.cancel')}</Button>
          <Button variant="danger-solid" disabled={busy || doomed.length === 0} onClick={() => void remove()}>
            {progress ? t('deleteChats.deleting', progress) : t('deleteChats.confirm', { count: doomed.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
