/** What a list of the notes in a folder shows, chosen before it is put into a note. */

import * as React from 'react'
import { ChevronLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { listLine } from './list-line'
import type { FilesStore } from './store'

const LABEL = 'flex items-center gap-2 rounded-md px-2 py-1 text-label text-secondary hover:bg-fill-hover'

/** `folder`: from the folder of the note, which is `base` */
export function ListOptions({ folder, base, store, onBack, onInsert }: { folder: string; base: string; store: FilesStore; onBack: () => void; onInsert: (line: string) => void }) {
  const { t } = useTranslation()
  const [deep, setDeep] = React.useState(false)
  const [names, setNames] = React.useState<string[]>([])
  const [picked, setPicked] = React.useState<string[]>([])
  React.useEffect(() => {
    let stale = false
    // Without an answer, as from an older server, the list has the descriptions alone
    store.api('noteProperties', { path: folder === '.' ? base : `${base}/${folder}`, deep }).catch((): string[] => []).then(found => {
      if (stale) return
      setNames(found)
      setPicked(picked => picked.filter(name => found.includes(name)))
    })
    return () => { stale = true }
  }, [store, base, folder, deep])
  // In the order they are shown, not the one they were picked in
  const line = listLine(folder, deep, names.filter(name => picked.includes(name)))

  return (
    <div className="w-full min-w-64">
      <button type="button" autoFocus onClick={onBack} aria-label={t('common.back')} className="flex w-full items-center gap-1 rounded-md px-1 py-1 text-left text-label outline-none hover:bg-fill-hover focus-visible:bg-fill-hover">
        <ChevronLeft className="size-4 shrink-0" />
        <span className="truncate">{folder === '.' ? t('sonjjFiles.thisFolder') : folder}</span>
      </button>
      <label className={LABEL}>
        <input type="checkbox" className="accent-accent" checked={deep} onChange={event => setDeep(event.target.checked)} />
        {t('sonjjFiles.listSubfolders')}
      </label>
      {names.length > 0 && <p className="px-2 pb-1 pt-2 text-label-sm text-tertiary">{t('sonjjFiles.listShow')}</p>}
      <div className="max-h-48 overflow-y-auto">
        {names.map(name => (
          <label key={name} className={LABEL}>
            <input type="checkbox" className="shrink-0 accent-accent" checked={picked.includes(name)} onChange={event => setPicked(event.target.checked ? [...picked, name] : picked.filter(other => other !== name))} />
            <span className="truncate">{name}</span>
          </label>
        ))}
      </div>
      {/* So that one learns to type it, and to change it later */}
      <code className="mx-2 my-2 block text-label-sm text-tertiary [overflow-wrap:anywhere]">{line}</code>
      <div className="flex justify-end p-1"><Button size="sm" onClick={() => onInsert(line)}>{t('sonjjFiles.insertList')}</Button></div>
    </div>
  )
}
