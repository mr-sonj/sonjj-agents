/** All about one shared folder: the link, who is in, what could not be merged, and old versions. */

import * as React from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { Copy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { OldVersion, SharedFolder } from '@craft-agent/shared/sonjj/team/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useActiveWorkspace } from '@/context/AppShellContext'
import { useRegisterModal } from '@/context/ModalContext'
import { navigate, routes } from '@/lib/navigate'
import { ConfirmDialog } from '../files/ConfirmDialog'
import type { FilesStore } from '../files/store'
import { askHere, errorText, myName, serverHost, shareOf, standingOf, type Ask } from './api'
import { Skipped } from './Skipped'
import { hereSharesAtom, sharesAtom } from './use-team'


export function ShareDialog({ store, folder, name, isHere = false, onClose }: { store: FilesStore; folder: string; name: string; isHere?: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const ask: Ask = isHere ? askHere : store.api
  const atom = isHere ? hereSharesAtom : sharesAtom
  const shares = useAtomValue(atom)
  const setShares = useSetAtom(atom)
  const share = shareOf(shares, folder)
  const remote = useActiveWorkspace()?.remoteServer?.url
  const host = isHere ? undefined : serverHost(remote)
  const [outside, setOutside] = React.useState(false)
  const [link, setLink] = React.useState<string | null>(null)
  const [isBusy, setIsBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [asking, setAsking] = React.useState<{ title: string; description: string; action: string; work: () => Promise<unknown> } | null>(null)
  const [shown, setShown] = React.useState<'versions' | 'skip' | null>(null)
  useRegisterModal(true, onClose)

  // The link is for one person. With somebody new in, it is used up
  const count = share?.people.length ?? 0
  const invited = React.useRef(count)
  React.useEffect(() => {
    if (count > invited.current) setLink(null)
    invited.current = count
  }, [count])

  const attempt = async (work: () => Promise<unknown>) => {
    setIsBusy(true)
    setError(null)
    try {
      await work()
      setShares(await ask('teamList', {}))
    } catch (error) {
      setError(errorText(error))
    } finally {
      setIsBusy(false)
    }
  }
  const invite = () => attempt(async () => {
    const made = await ask('teamShare', { path: folder, me: myName(), outside, host })
    setLink(made)
    await navigator.clipboard.writeText(made).then(() => toast.success(t('sonjjTeam.linkCopied')), () => {})
  })

  return (
    <Dialog open onOpenChange={isOpen => !isOpen && onClose()}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6 [overflow-wrap:anywhere]">{t('sonjjTeam.shareTitle', { name })}</DialogTitle>
          <DialogDescription>{share ? t(`sonjjTeam.is.${standingOf(share)}`) : t('sonjjTeam.shareMeans')}</DialogDescription>
        </DialogHeader>

        {share?.role !== 'guest' && (
          <section className="space-y-3">
            <p className="text-label text-secondary [overflow-wrap:anywhere]">{host === undefined ? t('sonjjTeam.fromHere') : t('sonjjTeam.fromServer', { host })}</p>
            {link ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 rounded-md bg-fill-hover py-1.5 pl-2.5 pr-1.5">
                  <input readOnly aria-label={t('sonjjTeam.link')} value={link} onFocus={event => event.target.select()} className="min-w-0 flex-1 truncate bg-transparent font-mono text-mono-ui text-secondary outline-none" />
                  <Button size="sm" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success(t('sonjjTeam.linkCopied')))}><Copy />{t('common.copy')}</Button>
                </div>
                <p className="text-label-sm text-tertiary">{t('sonjjTeam.linkMeans')}</p>
              </div>
            ) : (
              <>
                {!share?.outside && (
                  <label className="flex items-start gap-2.5 text-label text-foreground">
                    <input type="checkbox" className="mt-0.5 accent-accent" checked={outside} disabled={isBusy} onChange={event => setOutside(event.target.checked)} />
                    <span>{t('sonjjTeam.outside')}<span className="block text-label-sm text-tertiary">{t('sonjjTeam.outsideMeans')}</span></span>
                  </label>
                )}
                <Button className="w-full" disabled={isBusy} onClick={() => void invite()}>{t(share ? 'sonjjTeam.inviteAnother' : 'sonjjTeam.createLink')}</Button>
              </>
            )}
          </section>
        )}

        {!!share?.people.length && (
          <section className="space-y-1">
            <h3 className="text-label font-medium text-foreground">{t('sonjjTeam.people')}</h3>
            {share.people.map(person => (
              <div key={person.device} className="flex items-center gap-2 text-label">
                <span className="min-w-0 flex-1 truncate text-foreground">{person.name}</span>
                <span className="shrink-0 text-label-sm text-tertiary">{!person.connected ? t('sonjjTeam.away') : person.missing ? t('sonjjTeam.missing', { n: person.missing }) : t('sonjjTeam.upToDate')}</span>
                <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => setAsking({ title: t('sonjjTeam.removeTitle', { person: person.name }), description: t('sonjjTeam.accessEnds'), action: t('sonjjTeam.revoke'), work: () => ask('teamRevoke', { id: share.id, device: person.device }) })}>{t('sonjjTeam.revoke')}</Button>
              </div>
            ))}
          </section>
        )}

        {share?.problem && <p role="alert" className="text-label text-destructive [overflow-wrap:anywhere]">{share.problem}</p>}
        {!!share?.conflicts.length && <Conflicts share={share} isBusy={isBusy} attempt={attempt} ask={ask} store={isHere ? null : store} onClose={onClose} />}
        {error && <p role="alert" className="text-label text-destructive [overflow-wrap:anywhere]">{error}</p>}

        {share && (
          <section className="flex flex-wrap gap-2 border-t border-subtle pt-3">
            <Button size="sm" variant="ghost" aria-expanded={shown === 'versions'} onClick={() => setShown(shown === 'versions' ? null : 'versions')}>{t('sonjjTeam.versions')}</Button>
            {/* An older server does not know it */}
            {share.skip && <Button size="sm" variant="ghost" aria-expanded={shown === 'skip'} onClick={() => setShown(shown === 'skip' ? null : 'skip')}>{t('sonjjTeam.skip')}</Button>}
            <Button size="sm" variant="ghost" className="ml-auto text-destructive" disabled={isBusy}
              onClick={() => setAsking(share.role === 'owner'
                ? { title: t('sonjjTeam.stopTitle', { name }), description: t('sonjjTeam.accessEnds'), action: t('sonjjTeam.stop'), work: () => ask('teamUnshare', { id: share.id }).then(() => setLink(null)) }
                : { title: t('sonjjTeam.leaveTitle', { name }), description: t('sonjjTeam.leaveMeans'), action: t('sonjjTeam.leave'), work: () => ask('teamLeave', { id: share.id }) })}>
              {t(share.role === 'owner' ? 'sonjjTeam.stop' : 'sonjjTeam.leave')}
            </Button>
            {shown === 'versions' && <Versions share={share} ask={ask} store={store} />}
            {shown === 'skip' && share.skip && <Skipped skip={share.skip} ask={ask} save={skip => ask('teamSkip', { id: share.id, skip }).then(async () => setShares(await ask('teamList', {})))} />}
          </section>
        )}
        {asking && <ConfirmDialog {...asking} onConfirm={() => void attempt(asking.work)} onClose={() => setAsking(null)} />}
      </DialogContent>
    </Dialog>
  )
}

/** `store`: null when the workspace on screen has other files, which cannot open these */
function Conflicts({ share, ask, store, isBusy, attempt, onClose }: { share: SharedFolder; ask: Ask; store: FilesStore | null; isBusy: boolean; attempt: (work: () => Promise<unknown>) => Promise<void>; onClose: () => void }) {
  const { t } = useTranslation()
  const merge = ({ original, copy }: SharedFolder['conflicts'][number]) => {
    onClose()
    const at = (path: string) => `${share.path}/${path}`
    navigate(routes.action.newSession({ input: t('sonjjTeam.mergePrompt', { original: at(original), copy: at(copy) }), send: true, workdir: share.path }))
  }
  return (
    <section className="space-y-3">
      <h3 className="text-label font-medium text-foreground">{t('sonjjTeam.conflicts')}</h3>
      {share.conflicts.map(conflict => {
        const keep = (choice: 'original' | 'copy' | 'both') => () => void attempt(() => ask('teamResolve', { id: share.id, copy: conflict.copy, keep: choice }))
        const open = (path: string) => void store?.open(`${share.path}/${path}`).then(onClose)
        return (
          <div key={conflict.copy} className="space-y-1.5">
            <div className="text-label text-secondary [overflow-wrap:anywhere]">{conflict.original}</div>
            <div className="flex flex-wrap gap-1.5">
              {store && (
                <>
                  <Button size="sm" onClick={() => merge(conflict)}>{t('sonjjTeam.askAgent')}</Button>
                  <Button size="sm" variant="ghost" onClick={() => open(conflict.original)}>{t('sonjjTeam.openFirst')}</Button>
                  <Button size="sm" variant="ghost" onClick={() => open(conflict.copy)}>{t('sonjjTeam.openSecond')}</Button>
                </>
              )}
              {share.role === 'owner' && (
                <>
                  <Button size="sm" variant="secondary" disabled={isBusy} onClick={keep('original')}>{t('sonjjTeam.keepFirst')}</Button>
                  <Button size="sm" variant="secondary" disabled={isBusy} onClick={keep('copy')}>{t('sonjjTeam.keepSecond')}</Button>
                  <Button size="sm" variant="secondary" disabled={isBusy} onClick={keep('both')}>{t('sonjjTeam.keepBoth')}</Button>
                </>
              )}
            </div>
          </div>
        )
      })}
    </section>
  )
}

function Versions({ share, ask, store }: { share: SharedFolder; ask: Ask; store: FilesStore }) {
  const { t, i18n } = useTranslation()
  const [versions, setVersions] = React.useState<OldVersion[] | null>(null)
  const [picked, setPicked] = React.useState<ReadonlySet<OldVersion>>(new Set())
  const [error, setError] = React.useState<string | null>(null)
  const load = React.useCallback(() => ask('teamVersions', { id: share.id }).then(setVersions, error => setError(errorText(error))), [ask, share.id])
  React.useEffect(() => { void load() }, [load])

  const putBack = async () => {
    try {
      // One version of each file: the newest that was picked
      const chosen = [...new Map([...picked].reverse().map(version => [version.path, version])).values()]
      store.forgetRecent()
      const failed = await ask('teamPutBack', { id: share.id, versions: chosen.map(({ path, time }) => ({ path, time })) })
      if (failed.length) toast.error(t('sonjjTeam.notPutBack'), { description: failed.join(', ') })
      else toast.success(t('sonjjTeam.putBackDone', { n: chosen.length }))
      setPicked(new Set())
      await load()
    } catch (error) {
      setError(errorText(error))
    }
  }

  if (error) return <p role="alert" className="w-full text-label text-destructive [overflow-wrap:anywhere]">{error}</p>
  if (!versions) return null
  if (!versions.length) return <p className="w-full text-label-sm text-tertiary">{t('sonjjTeam.noVersions')}</p>
  return (
    <div className="w-full space-y-2">
      <p className="text-label-sm text-tertiary">{t('sonjjTeam.versionsMean')}</p>
      <div className="max-h-56 overflow-y-auto">
        {versions.map(version => (
          <label key={`${version.path}:${version.time}`} className="flex items-center gap-2 py-0.5 text-label">
            <input type="checkbox" className="accent-accent" checked={picked.has(version)} onChange={event => {
              const next = new Set(picked)
              if (event.target.checked) next.add(version)
              else next.delete(version)
              // In the order listed, newest first
              setPicked(new Set(versions.filter(item => next.has(item))))
            }} />
            <span className="min-w-0 flex-1 truncate text-secondary" title={version.path}>{version.path}</span>
            <span className="shrink-0 text-label-sm text-tertiary">{new Date(version.time).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' })}</span>
          </label>
        ))}
      </div>
      <Button size="sm" disabled={!picked.size} onClick={() => void putBack()}>{t('sonjjTeam.putBack')}</Button>
    </div>
  )
}
