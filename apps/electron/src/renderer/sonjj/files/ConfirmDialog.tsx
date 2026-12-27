import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useRegisterModal } from '@/context/ModalContext'

export function ConfirmDialog({ title, description, action, danger = true, other, onConfirm, onClose }: {
  title: string
  description: ReactNode
  action: string
  danger?: boolean
  /** Another way to go on */
  other?: { action: string; onConfirm: () => void }
  onConfirm: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  useRegisterModal(true, onClose)
  return (
    <Dialog open onOpenChange={isOpen => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">{title}</DialogTitle>
          <DialogDescription asChild={typeof description !== 'string'}>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          {other && <Button variant="secondary" onClick={() => { onClose(); other.onConfirm() }}>{other.action}</Button>}
          <Button autoFocus variant={danger ? 'danger-solid' : 'primary'} onClick={() => { onClose(); onConfirm() }}>{action}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
