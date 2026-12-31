/** Opening a folder somebody shares: the link is enough, the rest is filled in. */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { readInvite } from '@craft-agent/shared/sonjj/team/invite'
import { SettingsInput } from '@/components/settings'
import { Button } from '@/components/ui/button'
import type { Workspace } from '../../../shared/types'
import { askHere, myName, setMyName, workspaceAt } from './api'

interface JoinShareProps {
  link: string
  onJoined: (workspace: Workspace) => void
  onBusy?: (isBusy: boolean) => void
}

export function JoinShare({ link, onJoined, onBusy }: JoinShareProps) {
  const { t } = useTranslation()
  const [text, setText] = React.useState(link)
  const [me, setMe] = React.useState(myName())
  const [into, setInto] = React.useState('')
  const [isJoining, setIsJoining] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const invite = React.useMemo(() => readInvite(text), [text])
  const name = invite?.name

  React.useEffect(() => {
    if (!name) return
    let stale = false
    askHere('teamHere', { name }).then(here => {
      if (stale) return
      if (!here) return setError(t('sonjjTeam.cannotHere'))
      setInto(here.into)
      setMe(known => known || here.me)
    }, error => { if (!stale) setError(String(error instanceof Error ? error.message : error)) })
    return () => { stale = true }
  }, [name, t])

  const join = async () => {
    setIsJoining(true)
    onBusy?.(true)
    setError(null)
    try {
      setMyName(me.trim())
      const path = await askHere('teamJoin', { link: text, me: me.trim(), into })
      // Joined before, and only opening it had failed; or the link was opened again
      const known = await workspaceAt(path)
      if (known) return onJoined(known)
      const { path: root } = await window.electronAPI.checkWorkspaceSlug(`shared-${crypto.randomUUID().slice(0, 8)}`)
      const workspace = await window.electronAPI.createWorkspace(root, name!)
      await window.electronAPI.updateWorkspaceSetting(workspace.id, 'workingDirectory', path)
      onJoined(workspace)
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setIsJoining(false)
      onBusy?.(false)
    }
  }
  // Not the name in the link: whoever made it could lead out of the chosen folder. This one was cleaned
  const nameIn = (path: string) => path.split(/[\\/]/).pop() ?? ''
  const choose = async () => {
    const folder = await window.electronAPI.openFolderDialog()
    if (folder) setInto(`${folder.replace(/[\\/]+$/, '')}/${nameIn(into)}`)
  }

  return (
    <form className="w-full space-y-4" onSubmit={event => { event.preventDefault(); void join() }}>
      {!readInvite(link) && (
        <SettingsInput label={t('sonjjTeam.link')} value={text} onChange={value => { setText(value); setError(null) }} disabled={isJoining}
          error={text.trim() && !invite ? t('sonjjTeam.badLink') : undefined} />
      )}
      {invite && (
        <>
          <SettingsInput label={t('sonjjTeam.yourName')} value={me} onChange={setMe} disabled={isJoining} />
          <div className="space-y-1 text-label">
            <div className="font-medium text-foreground">{t('sonjjTeam.savedIn')}</div>
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 text-secondary [overflow-wrap:anywhere]">{into}</span>
              <Button type="button" size="sm" variant="ghost" disabled={isJoining} onClick={() => void choose()}>{t('common.change')}</Button>
            </div>
          </div>
          <p className="text-label-sm text-tertiary">{t('sonjjTeam.joinMeans')}</p>
        </>
      )}
      {error && <p role="alert" className="text-label text-destructive [overflow-wrap:anywhere]">{error}</p>}
      <Button type="submit" className="w-full" disabled={!invite || !into || !me.trim() || isJoining}>{t('sonjjTeam.join')}</Button>
    </form>
  )
}
