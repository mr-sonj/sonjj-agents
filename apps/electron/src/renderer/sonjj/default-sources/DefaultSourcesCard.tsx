/** The default sources of a workspace: one line that says which are on, and the switches below it once it is opened. */

import * as React from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SettingsCard, SettingsCardDivider, SettingsRow } from '@/components/settings'
import { cn } from '@/lib/utils'
import type { LoadedSource } from '../../../shared/types'

/** `children`: a switch for each source */
export function DefaultSourcesCard({ sources, enabled, children }: { sources: LoadedSource[]; enabled: string[]; children: React.ReactNode }) {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = React.useState(false)
  const names = sources.filter(({ config }) => enabled.includes(config.slug)).map(({ config }) => config.name)
  return (
    <SettingsCard>
      <SettingsRow
        label={t('sonjjDefaultSources.on', { on: names.length, all: sources.length })}
        description={names.length > 0 ? <span className="line-clamp-2">{names.join(', ')}</span> : undefined}
        onClick={() => setIsOpen(open => !open)}
      >
        <ChevronRight aria-hidden className={cn('h-4 w-4 text-tertiary transition-transform', isOpen && 'rotate-90')} />
      </SettingsRow>
      {isOpen && (
        <div className="max-h-96 overflow-y-auto">
          {React.Children.map(children, (child, i) => <>{i > 0 && <SettingsCardDivider />}{child}</>)}
        </div>
      )}
    </SettingsCard>
  )
}
