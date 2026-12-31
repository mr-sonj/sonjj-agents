/** What sharing needs whatever is on screen: the dialogs, and telling who came in or that access is over. */

import * as React from 'react'
import { useAtom, useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { SharedFolder } from '@craft-agent/shared/sonjj/team/types'
import { readInvite } from '@craft-agent/shared/sonjj/team/invite'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { Workspace } from '../../../shared/types'
import { useFilesStore } from '../files/use-files'
import { canJoin, newsOf } from './api'
import { JoinShare } from './JoinShare'
import { ShareDialog } from './ShareDialog'
import { joinLinkAtom, sharesAtom, sharingAtom, useLookAtShares, useOver } from './use-team'

export function TeamHost({ onOpenWorkspace }: { onOpenWorkspace: (workspace: Workspace) => void }) {
  const { t } = useTranslation()
  const store = useFilesStore()
  useLookAtShares(store)
  const shares = useAtomValue(sharesAtom)
  const [sharing, setSharing] = useAtom(sharingAtom)
  const [link, setLink] = useAtom(joinLinkAtom)

  useOver(share => toast.warning(t('sonjjTeam.isOver', { name: share.name }), {
    description: share.copy === 'kept' ? t('sonjjTeam.isOverKept', { path: share.path }) : t('sonjjTeam.isOverMeans'), duration: Infinity, closeButton: true,
  }))

  const last = React.useRef<SharedFolder[] | null>(null)
  React.useEffect(() => {
    if (last.current && shares) {
      for (const { share, name } of newsOf(last.current, shares)) toast.success(t('sonjjTeam.cameIn', { person: name, name: share.name }))
    }
    last.current = shares
  }, [shares, t])

  const close = () => setLink(null)
  return (
    <>
      {sharing && store && <ShareDialog key={`${sharing.isHere}:${sharing.path}`} store={store} folder={sharing.path} name={sharing.name} isHere={sharing.isHere} onClose={() => setSharing(null)} />}
      {link !== null && canJoin() && (
        <Dialog open onOpenChange={isOpen => !isOpen && close()}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="pr-6 [overflow-wrap:anywhere]">{readInvite(link)?.name ?? t('sonjjTeam.joinTitle')}</DialogTitle>
              <DialogDescription>{t('sonjjTeam.joinDesc')}</DialogDescription>
            </DialogHeader>
            <JoinShare key={link} link={link} onJoined={workspace => { close(); onOpenWorkspace(workspace) }} />
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
