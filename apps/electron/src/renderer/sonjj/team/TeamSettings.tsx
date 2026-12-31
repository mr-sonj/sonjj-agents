/** Settings > Team: every folder shared from or to this computer and the server of this workspace, and with whom. A click opens its Share dialog. */

import { useAtomValue, useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import type { SharedFolder } from '@craft-agent/shared/sonjj/team/types'
import { SettingsCard, SettingsPage, SettingsRow, SettingsSection } from '@/components/settings'
import { Button } from '@/components/ui/button'
import { useActiveWorkspace } from '@/context/AppShellContext'
import { useFilesStore } from '../files/use-files'
import { askHere, canJoin, currentShares, serverHost, standingOf } from './api'
import { SkippedEverywhere } from './Skipped'
import { hereSharesAtom, joinLinkAtom, sharesAtom, sharingAtom } from './use-team'

export function TeamSettings() {
  const { t } = useTranslation()
  const store = useFilesStore()
  const shares = useAtomValue(sharesAtom)
  const openShare = useSetAtom(sharingAtom)
  const openJoin = useSetAtom(joinLinkAtom)
  const here = useAtomValue(hereSharesAtom)
  const host = serverHost(useActiveWorkspace()?.remoteServer?.url)
  // Two computers when the workspace is on a server: each shares its own folders
  const computers = [
    { title: host === undefined ? t('sonjjTeam.onHere') : t('sonjjTeam.onServer', { host }), shares, isHere: false },
    ...(host !== undefined && canJoin() ? [{ title: t('sonjjTeam.onHere'), shares: here, isHere: true }] : []),
  ].flatMap(({ shares, ...computer }) => shares ? [{ ...computer, current: currentShares(shares) }] : [])

  const who = (share: SharedFolder) => share.role === 'guest'
    ? t('sonjjTeam.sharedWithYou')
    : share.people.map(({ name, connected }) => connected ? name : `${name} (${t('sonjjTeam.away')})`).join(', ')
  return (
    <SettingsPage title={t('sonjjTeam.settings')} description={t('sonjjTeam.settingsShort')}>
      <SettingsSection title={t('sonjjTeam.synced')} description={t('sonjjTeam.settingsDesc')}
        action={computers.length > 0 && canJoin() && <Button size="sm" variant="ghost" onClick={() => openJoin('')}>{t('sonjjTeam.joinTitle')}</Button>}>
        {computers.map(({ title, current, isHere }) => (
          <div key={title} className="space-y-1.5">
            <h4 className="text-label font-medium text-secondary [overflow-wrap:anywhere]">{title}</h4>
            <SettingsCard>
              {current.map(share => (
                <SettingsRow key={share.id} label={share.name} onClick={() => openShare({ path: share.path, name: share.name, isHere })}
                  description={<>{who(share) && <span className="block text-foreground">{who(share)}</span>}{share.path}</>}>
                  <span className="max-w-48 text-right text-label-sm text-tertiary">{t(`sonjjTeam.is.${standingOf(share)}`)}</span>
                </SettingsRow>
              ))}
              {!current.length && <p className="px-4 py-3 text-sm text-muted-foreground">{t('sonjjTeam.nothingShared')}</p>}
            </SettingsCard>
          </div>
        ))}
        {/* Not known yet, or computers that cannot share */}
        {!computers.length && <SettingsCard><p className="px-4 py-3 text-sm text-muted-foreground">{t('sonjjTeam.unavailable')}</p></SettingsCard>}
      </SettingsSection>
      {computers.length > 0 && (
        <SettingsSection title={t('sonjjTeam.skip')} description={t('sonjjTeam.skipEverywhereDesc')}>
          {computers.map(({ title, isHere }) => {
            const ask = isHere ? askHere : store?.api
            return ask && <SettingsCard key={`${isHere}:${title}`}><SkippedEverywhere title={computers.length > 1 ? title : undefined} ask={ask} /></SettingsCard>
          })}
        </SettingsSection>
      )}
    </SettingsPage>
  )
}
