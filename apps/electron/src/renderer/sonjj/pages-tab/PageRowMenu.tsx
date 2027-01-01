import { useEffect, useRef } from 'react'
import { atom, useAtom, useAtomValue, useSetAtom } from 'jotai'
import { PanelsTopLeft, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { pageGroupsAtom, pageGroupsSupportedAtom, pagesAtom } from '@/atoms/pages'
import { DeletePageDialog } from '@/components/pages/DeletePageDialog'
import { CreateGroupPopover, type PendingGroup } from '@/components/pages/groups/CreateGroupPopover'
import { MoveToGroupMenu } from '@/components/pages/groups/MoveToGroupMenu'
import { dropTargetId, groupOfPage } from '@/components/pages/groups/page-groups'
import { useMenuComponents } from '@/components/ui/menu-context'
import { usePageGroupCommands } from '@/hooks/usePageGroups'
import { navigate, routes } from '@/lib/navigate'
import type { LoadedPage } from '@craft-agent/shared/pages/types'

/** What the menu asks for. It closes on a click, so what it opens lives in PageRowDialogs. */
const pageToDeleteAtom = atom<LoadedPage | null>(null)
const pageToGroupAtom = atom<PendingGroup | null>(null)

/** Right-click menu of a page in the sidebar */
export function PageRowMenu({ workspaceId, pageId }: { workspaceId: string | null | undefined; pageId: string }) {
  const { t } = useTranslation()
  const { MenuItem, Separator } = useMenuComponents()
  const page = useAtomValue(pagesAtom).find(item => item.config.id === pageId)
  const groups = useAtomValue(pageGroupsAtom)
  const groupsSupported = useAtomValue(pageGroupsSupportedAtom)
  const setToDelete = useSetAtom(pageToDeleteAtom)
  const setToGroup = useSetAtom(pageToGroupAtom)
  const { run } = usePageGroupCommands(workspaceId)
  // Once the menu is gone it gives the focus back to the row, which would close a prompt that is already open
  const groupAfterClose = useRef<PendingGroup | null>(null)
  useEffect(() => () => {
    const pending = groupAfterClose.current
    if (pending) setTimeout(() => setToGroup(pending), 0)
  }, [setToGroup])
  if (!page) return null
  const { name, slug } = page.config
  return (
    <>
      <MenuItem onClick={() => navigate(routes.view.pages(slug))}>
        <PanelsTopLeft />
        {t('common.open')}
      </MenuItem>
      {groupsSupported && (
        <MoveToGroupMenu
          groups={groups}
          currentGroupId={groupOfPage(groups, pageId)?.id ?? null}
          onMove={groupId => void run({ type: 'move', pageIds: [pageId], groupId })}
          onNewGroup={() => { groupAfterClose.current = {
            pageIds: [pageId],
            pageNames: [name],
            anchor: document.querySelector<HTMLElement>(`[data-dnd-drop="${CSS.escape(dropTargetId({ kind: 'page', pageId }))}"]`),
          } }}
        />
      )}
      <Separator />
      <MenuItem variant="destructive" onClick={() => setToDelete(page)}>
        <Trash2 />
        {t('pages.deletePage')}
      </MenuItem>
    </>
  )
}

/** The dialogs of PageRowMenu. Mount once. */
export function PageRowDialogs({ workspaceId, openSlug }: {
  workspaceId: string | null | undefined
  /** The page on screen: deleting it goes back to the library */
  openSlug: string | undefined
}) {
  const { t } = useTranslation()
  const [toDelete, setToDelete] = useAtom(pageToDeleteAtom)
  const [toGroup, setToGroup] = useAtom(pageToGroupAtom)
  const { run } = usePageGroupCommands(workspaceId)
  // Deleting takes a while on a server: what counts is the page on screen by then
  const openNow = useRef(openSlug)
  openNow.current = openSlug

  const deletePage = async () => {
    if (!workspaceId || !toDelete) return
    const { slug, name } = toDelete.config
    setToDelete(null)
    try {
      const result = await window.electronAPI.deletePage(workspaceId, slug)
      if (result?.publicCopyMayRemain) {
        toast.warning(t('toast.pageDeleted', { name }), { description: t('toast.pagePublicCopyMayRemain') })
      } else {
        toast.success(t('toast.pageDeleted', { name }))
      }
      if (slug === openNow.current) navigate(routes.view.pages())
    } catch (err) {
      toast.error(t('toast.pageDeleteFailed'), { description: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <>
      <DeletePageDialog
        pageName={toDelete?.config.name ?? null}
        shared={Boolean(toDelete?.config.share)}
        onConfirm={() => void deletePage()}
        onCancel={() => setToDelete(null)}
      />
      <CreateGroupPopover
        pending={toGroup}
        onCreate={(name, pageIds) => {
          setToGroup(null)
          void run({ type: 'create', name, pageIds })
        }}
        onCancel={() => setToGroup(null)}
      />
    </>
  )
}
