/** ⌘O anywhere: open a file by its name. */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useRegisterModal } from '@/context/ModalContext'
import { isMac } from '@/lib/platform'
import { cn } from '@/lib/utils'
import { folderOf, nameOf } from './paths'
import type { FilesStore } from './store'
import { useFileMatches } from './use-file-matches'
import { useOpenFile } from './use-files'

export function QuickOpen({ store }: { store: FilesStore }) {
  const [isOpen, setIsOpen] = React.useState(false)
  React.useEffect(() => {
    const look = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'o' || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
      // ⌃O is a key of its own in text on a Mac
      if (isMac && !event.metaKey) return
      event.preventDefault()
      event.stopPropagation()
      // Not over a question that waits for an answer
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) setIsOpen(true)
    }
    window.addEventListener('keydown', look, true)
    return () => window.removeEventListener('keydown', look, true)
  }, [])
  return isOpen && <Picker store={store} onClose={() => setIsOpen(false)} />
}

function Picker({ store, onClose }: { store: FilesStore; onClose: () => void }) {
  const { t } = useTranslation()
  useRegisterModal(true, onClose)
  const openFile = useOpenFile(store)
  const [query, setQuery] = React.useState('')
  const [picked, setPicked] = React.useState(0)
  const wanted = query.trim()
  const found = useFileMatches(store, wanted)
  // Nothing typed: the files that are open, to go to another one
  const files = wanted
    ? (found?.files ?? []).map(({ path, name, folder }) => ({ path, name, folder }))
    : store.state.tabs.filter(tab => tab !== store.state.active).map(({ state: { path } }) => ({ path, name: nameOf(path), folder: nameOf(folderOf(path)) }))
  const at = Math.min(picked, files.length - 1)
  const opened = React.useRef(false)

  const open = (path: string) => {
    opened.current = true
    onClose()
    void openFile(path)
  }
  return (
    <Dialog open onOpenChange={isOpen => !isOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-[20%] translate-y-0 gap-0 p-2 sm:max-w-lg"
        // The keyboard goes to the file
        onCloseAutoFocus={event => { if (opened.current) event.preventDefault() }}
      >
        <DialogTitle className="sr-only">{t('sonjjFiles.quickOpen')}</DialogTitle>
        <input
          autoFocus
          value={query}
          placeholder={t('sonjjFiles.quickOpen')}
          aria-label={t('sonjjFiles.quickOpen')}
          onChange={event => { setQuery(event.target.value); setPicked(0) }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
            if (step && files.length > 0) {
              event.preventDefault()
              setPicked((at + step + files.length) % files.length)
            }
            // Not one of an earlier query
            if (event.key === 'Enter' && files[at] && (!wanted || found?.query === wanted)) {
              event.preventDefault()
              open(files[at].path)
            }
          }}
          className="h-9 w-full rounded-md bg-transparent px-2 outline-none placeholder:text-tertiary"
        />
        <div className="max-h-80 overflow-y-auto">
          {wanted && found && files.length === 0 && <p className="px-2 py-1.5 text-label-sm text-tertiary">{found.error ?? t('sonjjFiles.noMatches')}</p>}
          {files.map((file, i) => <Row key={file.path} file={file} isPicked={i === at} onOpen={() => open(file.path)} />)}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Row({ file, isPicked, onOpen }: { file: { path: string; name: string; folder: string }; isPicked: boolean; onOpen: () => void }) {
  const ref = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => { if (isPicked) ref.current?.scrollIntoView({ block: 'nearest' }) }, [isPicked])
  return (
    <button ref={ref} type="button" tabIndex={-1} title={file.path} onClick={onOpen} className={cn('flex w-full min-w-0 items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-label hover:bg-fill-hover', isPicked && 'bg-fill-selected')}>
      <span className="truncate">{file.name.replace(/\.md$/i, '')}</span>
      <span className="min-w-0 flex-1 truncate text-label-sm text-tertiary">{file.folder}</span>
    </button>
  )
}
