import { useTranslation } from 'react-i18next'
import { PAGE_KIND_ICONS } from '@/components/pages/page-visuals'
import type { PageKind } from '@craft-agent/shared/pages/types'

function PageKindIcon({ kind }: { kind: PageKind }) {
  const { t } = useTranslation()
  const Icon = PAGE_KIND_ICONS[kind]
  const name = t(`pages.kind.${kind}`)
  return <span role="img" aria-label={name} title={name} className="flex size-4"><Icon className="size-4" /></span>
}

/** The icon of a page's row: its kind, as in the library. */
export const pageKindIcon = (kind: PageKind) => <PageKindIcon kind={kind} />

/** In place of the rows while there are none. What pages are is on the library, next to it. */
export function PagesTabNote() {
  const { t } = useTranslation()
  return <div className="px-4 pt-2.5 pb-1 text-label text-tertiary">{t('pages.emptyTitle')}</div>
}
