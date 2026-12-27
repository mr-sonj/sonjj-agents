import * as React from 'react'
import { useAtom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'
import { BookOpen, Pencil, WrapText } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { useAppShellContext } from '@/context/AppShellContext'
import { cn } from '@/lib/utils'
import { Backlinks } from './Backlinks'
import { ConfirmDialog } from './ConfirmDialog'
import type { OpenFile } from './open-file'
import { folderOf, isAbsolutePath, isMarkdown } from './paths'
import type { FilesStore } from './store'
import { useAddToChat } from './use-add-to-chat'
import { usePictures } from './use-pictures'
import { errorText, useOpenFile, useSelected } from './use-files'
import { headingOf, relativeLinkTarget, wikiLinkTarget } from './wiki-links'

// Loaded with the first file opened
const CodeEditor = React.lazy(() => import('./CodeEditor'))
const ConflictDiff = React.lazy(() => import('./ConflictDiff'))
const MarkdownView = React.lazy(() => import('./MarkdownView'))

/** Long lines go on below, or else scroll sideways. For every file. */
const wrapsLinesAtom = atomWithStorage('sonjj-files-wrap-lines', true, undefined, { getOnInit: true })

/** Why a file cannot be shown, in words. */
const LOAD_PROBLEMS: Record<string, string> = { 'too-large': 'sonjjFiles.tooLarge', binary: 'sonjjFiles.notText' }

export const FileTab = React.memo(function FileTab({ file, store, isActive }: { file: OpenFile; store: FilesStore; isActive: boolean }) {
  const { t } = useTranslation()
  const { onOpenUrl, onOpenFile } = useAppShellContext()
  // Not the text, which changes with every key
  const path = useSelected(file, state => state.path)
  const problem = useSelected(file, state => state.problem)
  const focuses = useSelected(store, state => state.focuses)
  const takeFocus = React.useCallback(() => store.takeFocus(), [store])
  const [wrapsLines, setWrapsLines] = useAtom(wrapsLinesAtom)
  const [reading, setReading] = React.useState(false)
  const [comparing, setComparing] = React.useState(false)
  const [missing, setMissing] = React.useState<string | null>(null)
  const openFile = useOpenFile(store)
  const pictures = usePictures(file, store)
  const addToChat = useAddToChat(store)
  const isConflict = problem?.kind === 'conflict'
  const isComparing = comparing && isConflict
  React.useEffect(() => { if (!isConflict) setComparing(false) }, [isConflict])
  const isReading = reading && isMarkdown(path)

  // Nothing to type in: the request must not wait for a later editor
  React.useEffect(() => { if (isActive && isReading) store.takeFocus() }, [isActive, isReading, focuses, store])

  /** A link in the text: to a file, by name or path, or to the web. */
  const followLink = React.useCallback(async (url: string) => {
    const named = wikiLinkTarget(url)
    const target = named ? named.target : relativeLinkTarget(url)
    const heading = named ? named.heading : headingOf(url)
    if (!target) {
      if (named || url.startsWith('#')) file.goTo(heading)
      else onOpenUrl(url)
      return
    }
    try {
      const found = await store.api('resolveLink', { from: file.state.path, target, byPath: named === null })
      if (found) void openFile(found, heading)
      // Outside the folder: as a link in the chat
      else if (named === null && isAbsolutePath(target)) onOpenFile(target)
      // A name alone would be found next to this file once it is there
      else if (/[\\/]/.test(target)) toast.error(t('sonjjFiles.linkNotFound', { name: target }))
      else setMissing(/\.[a-z\d]{1,5}$/i.test(target) ? target : `${target}.md`)
    } catch (error) {
      toast.error(errorText(error))
    }
  }, [file, store, openFile, onOpenUrl, onOpenFile, t])

  return (
    <div role="tabpanel" className={cn('relative flex min-h-0 flex-1 flex-col', !isActive && 'hidden')}>
      {problem && (
        <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-subtle bg-info/10 px-4 py-2 text-label-sm">
          <span className="min-w-40 flex-1 [overflow-wrap:anywhere]">
            {problem.kind === 'conflict'
              ? t('sonjjFiles.conflict')
              : problem.kind === 'load'
                ? `${t('sonjjFiles.reloadFailed')}: ${LOAD_PROBLEMS[problem.message] ? t(LOAD_PROBLEMS[problem.message]!) : problem.message}`
                : `${t('sonjjFiles.saveFailed')}: ${problem.message}`}
          </span>
          {problem.kind === 'conflict' ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setComparing(!comparing)}>{t(comparing ? 'common.close' : 'sonjjFiles.compare')}</Button>
              <Button size="sm" variant="ghost" onClick={() => void file.reload()}>{t('sonjjFiles.reload')}</Button>
              <Button size="sm" variant="secondary" onClick={() => void file.overwrite()}>{t('sonjjFiles.overwrite')}</Button>
            </>
          ) : <Button size="sm" variant="secondary" onClick={() => void file.retry()}>{t('common.retry')}</Button>}
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {!isComparing && (
          <div className="absolute bottom-3 right-4 z-10 flex gap-1">
            {!isReading && (
              <HeaderIconButton
                className={cn('bg-floating shadow-elev-1', wrapsLines && 'text-accent hover:text-accent')}
                icon={<WrapText className="h-4 w-4" />}
                tooltip={t('sonjjFiles.wrapLines')}
                aria-pressed={wrapsLines}
                onClick={() => setWrapsLines(!wrapsLines)}
              />
            )}
            {isMarkdown(path) && (
              <HeaderIconButton
                className="bg-floating shadow-elev-1"
                icon={isReading ? <Pencil className="h-4 w-4" /> : <BookOpen className="h-4 w-4" />}
                tooltip={t(isReading ? 'sonjjFiles.edit' : 'sonjjFiles.read')}
                onClick={() => { void file.save(); setReading(!isReading); store.show(file) }}
              />
            )}
          </div>
        )}
        <React.Suspense fallback={null}>
          <div className={cn('min-h-0 flex-1', (isReading || isComparing) && 'hidden')}>
            <CodeEditor file={file} api={store.api} pictures={pictures} isActive={isActive && !isReading} wrapsLines={wrapsLines} focuses={focuses} takeFocus={takeFocus} onFollowLink={followLink} onAddToChat={part => void addToChat({ path, kind: 'file' }, part)} addToChatLabel={t('sonjjFiles.addToChat')} />
          </div>
          {isComparing && <ConflictDiff file={file} />}
          {isReading && !isComparing && <MarkdownView file={file} pictures={pictures} onFollowLink={followLink} />}
        </React.Suspense>
      </div>
      {isMarkdown(path) && <Backlinks path={path} store={store} isActive={isActive} onOpen={openFile} />}
      {missing && (
        <ConfirmDialog
          title={t('sonjjFiles.linkNotFound', { name: missing })}
          description={t('sonjjFiles.createLinked')}
          action={t('sonjjFiles.newFile')}
          danger={false}
          onConfirm={() => store.create(folderOf(path), missing, 'file').catch(error => toast.error(errorText(error)))}
          onClose={() => setMissing(null)}
        />
      )}
    </div>
  )
})
