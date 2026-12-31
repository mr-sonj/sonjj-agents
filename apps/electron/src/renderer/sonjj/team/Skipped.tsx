/** What a computer neither sends nor accepts: the same for everybody, and what the person here adds, for one folder or for all. */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { NEVER } from '@craft-agent/shared/sonjj/team/ignore'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { errorText, type Ask } from './api'

/** For all folders of the computer `ask` asks; null while unknown, or when its app is too old to have it */
export function useSkippedEverywhere(ask: Ask): [string[] | null, () => Promise<void>] {
  const [skip, setSkip] = React.useState<string[] | null>(null)
  const latest = React.useRef(ask)
  latest.current = ask
  const load = React.useCallback(async () => {
    const answer = await latest.current('teamSkipped', {}).catch(() => null)
    setSkip(Array.isArray(answer) ? answer : null)
  }, [])
  React.useEffect(() => { void load() }, [load])
  return [skip, load]
}

/** For one folder */
export function Skipped({ skip, ask, save }: { skip: string[]; ask: Ask; save: (skip: string[]) => Promise<unknown> }) {
  const { t } = useTranslation()
  const [everywhere] = useSkippedEverywhere(ask)
  return (
    <div className="w-full space-y-3">
      <Never everywhere={everywhere ?? []} />
      <SkipForm label={t('sonjjTeam.skipOwn')} skip={skip} save={save} />
    </div>
  )
}

/** For every folder of one computer. `title`: which one, when there are two */
export function SkippedEverywhere({ title, ask }: { title?: string; ask: Ask }) {
  const { t } = useTranslation()
  const [skip, load] = useSkippedEverywhere(ask)
  if (!skip) return null
  return (
    <div className="space-y-3 px-4 py-3">
      {title && <h4 className="text-label font-medium text-secondary [overflow-wrap:anywhere]">{title}</h4>}
      <Never />
      <SkipForm label={t('sonjjTeam.skipEverywhere')} skip={skip} save={async lines => { await ask('teamSkipEverywhere', { skip: lines }); await load() }} />
    </div>
  )
}

function Never({ everywhere = [] }: { everywhere?: string[] }) {
  const { t } = useTranslation()
  const groups = [['sonjjTeam.skipFromSettings', everywhere], ['sonjjTeam.skipSecrets', NEVER.secrets], ['sonjjTeam.skipSettings', NEVER.settings], ['sonjjTeam.skipMachine', NEVER.machine]] as const
  return (
    <>
      <p className="text-label-sm text-tertiary">{t('sonjjTeam.skipMeans')}</p>
      <div className="max-h-40 space-y-2 overflow-y-auto">
        {groups.filter(([, names]) => names.length).map(([title, names]) => (
          <div key={title}>
            <h5 className="text-label-sm text-secondary">{t(title)}</h5>
            <p className="font-mono text-mono-ui text-tertiary [overflow-wrap:anywhere]">{names.join('  ')}</p>
          </div>
        ))}
      </div>
    </>
  )
}

function SkipForm({ label, skip, save }: { label: string; skip: string[]; save: (skip: string[]) => Promise<unknown> }) {
  const { t } = useTranslation()
  const saved = skip.join('\n')
  const [text, setText] = React.useState(saved)
  const [isBusy, setIsBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  // As it was understood, once it is saved
  React.useEffect(() => setText(saved), [saved])
  const submit = async () => {
    setIsBusy(true)
    setError(null)
    try {
      await save(text.split('\n'))
      toast.success(t('sonjjTeam.skipSaved'))
    } catch (error) {
      setError(errorText(error))
    } finally {
      setIsBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      <label className="block space-y-1.5">
        <span className="text-label font-medium text-foreground">{label}</span>
        <Textarea rows={4} spellCheck={false} disabled={isBusy} className="font-mono text-mono-ui" value={text} onChange={event => setText(event.target.value)} />
        <span className="block text-label-sm text-tertiary">{t('sonjjTeam.skipOwnMeans')}</span>
      </label>
      {error && <p role="alert" className="text-label text-destructive [overflow-wrap:anywhere]">{error}</p>}
      <Button size="sm" disabled={isBusy || text === saved} onClick={() => void submit()}>{t('common.save')}</Button>
    </div>
  )
}
