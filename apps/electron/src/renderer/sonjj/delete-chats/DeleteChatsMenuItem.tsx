import { useSetAtom } from 'jotai'
import { Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MenuComponents } from '@/components/ui/menu-context'
import { deleteChatsAtom, type DeleteChatsRequest } from './request'

/** "Delete chats…" in any menu; `MenuItem` is that menu's own item. */
export function DeleteChatsMenuItem({ request, MenuItem }: {
  request: DeleteChatsRequest
  MenuItem: MenuComponents['MenuItem']
}) {
  const { t } = useTranslation()
  const open = useSetAtom(deleteChatsAtom)
  return (
    <MenuItem onClick={() => open(request)}>
      <Trash2 className="h-3.5 w-3.5" />
      <span className="flex-1">{'ids' in request ? t('deleteChats.group', { count: request.ids.length }) : t('deleteChats.menu')}</span>
    </MenuItem>
  )
}
