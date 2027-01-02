import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '../files/ConfirmDialog'
import { nameOf } from '../files/paths'

export function DiscardDialog({ paths, onConfirm, onClose }: { paths: string[]; onConfirm: () => void; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <ConfirmDialog
      title={paths.length === 1 ? t('sonjjGit.discardTitle', { name: nameOf(paths[0]!) }) : t('sonjjGit.discardAllTitle', { count: paths.length })}
      description={t('sonjjGit.discardDesc')}
      action={t('sonjjGit.discard')}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  )
}
