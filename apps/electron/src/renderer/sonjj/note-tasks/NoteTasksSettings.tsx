/** Whether to look for tasks in notes, and where in the working directory. */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { NoteTasksSettings as Settings } from '@craft-agent/shared/sonjj/note-tasks/types'
import { SettingsCard, SettingsRow, SettingsSection, SettingsSegmentedControl, SettingsToggle } from '@/components/settings'
import { WORKSPACE_SETTINGS_CHANGED_EVENT } from '@/context/AppShellContext'
import { ExtraSkillFolders } from '@/pages/settings/ExtraSkillFolders'
import { filesApi, hasFileExplorer } from '../files/api'
import { errorText } from '../files/use-files'
import { hasNoTasks } from './after-error'
import { useReadNoteTasks } from './store'

export function NoteTasksSettings({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation()
  /** `null`: no working directory. Undefined: not known yet, or a server that knows nothing of tasks */
  const [settings, setSettings] = React.useState<Settings | null>()
  const [failed, setFailed] = React.useState<string | null>(null)
  const latest = React.useRef<Settings>({ enabled: false, everywhere: true, folders: [], skip: [], follow: [] })
  const read = useReadNoteTasks(workspaceId)

  React.useEffect(() => {
    if (!hasFileExplorer()) return
    let stale = false
    const load = async () => {
      const api = filesApi(workspaceId)
      const saved = await api('root', {}) && await api('noteTasksSettings', {})
      if (stale) return
      if (saved) latest.current = saved
      setSettings(saved)
      setFailed(null)
    }
    const start = () => void load().catch(error => { if (!stale && !hasNoTasks(error)) setFailed(errorText(error)) })
    start()
    window.addEventListener(WORKSPACE_SETTINGS_CHANGED_EVENT, start)
    return () => {
      stale = true
      window.removeEventListener(WORKSPACE_SETTINGS_CHANGED_EVENT, start)
    }
  }, [workspaceId])

  if (settings === undefined) {
    return failed && (
      <SettingsSection title={t('sonjjNoteTasks.settings')}>
        <SettingsCard><p className="px-4 py-3 text-sm text-destructive">{failed}</p></SettingsCard>
      </SettingsSection>
    )
  }

  const save = async (change: Partial<Settings>) => {
    try {
      const saved = await filesApi(workspaceId)('noteTasksSaveSettings', { ...latest.current, ...change })
      latest.current = saved
      setSettings(saved)
      void read()
      return saved
    } catch (error) {
      toast.error(errorText(error))
      return null
    }
  }
  return (
    <>
      <SettingsSection title={t('sonjjNoteTasks.settings')} description={t('sonjjNoteTasks.settingsDesc')}>
        <SettingsCard>
          {settings
            ? <SettingsToggle label={t('sonjjNoteTasks.enable')} checked={settings.enabled} onCheckedChange={enabled => void save({ enabled })} />
            : <p className="px-4 py-3 text-sm text-muted-foreground">{t('sonjjNoteTasks.needsFolder')}</p>}
          {settings?.enabled && (
            <SettingsRow
              label={t('sonjjNoteTasks.where')}
              action={
                <SettingsSegmentedControl
                  aria-label={t('sonjjNoteTasks.where')}
                  value={settings.everywhere ? 'all' : 'chosen'}
                  onValueChange={where => void save({ everywhere: where === 'all' })}
                  options={[{ value: 'all', label: t('sonjjNoteTasks.everywhere') }, { value: 'chosen', label: t('sonjjNoteTasks.chosen') }]}
                />
              }
            />
          )}
        </SettingsCard>
        {settings?.enabled && !settings.everywhere && (
          <ExtraSkillFolders dirs={settings.folders} placeholder="notes/daily" addLabel={t('sonjjNoteTasks.addFolder')} onSave={async folders => (await save({ folders }))?.folders ?? null} />
        )}
      </SettingsSection>
      {settings?.enabled && (
        <SettingsSection title={t('sonjjNoteTasks.follow')} description={t('sonjjNoteTasks.followDesc')}>
          <ExtraSkillFolders dirs={settings.follow} placeholder="projects/TODO.md" addLabel={t('sonjjNoteTasks.addSkip')} onSave={async follow => (await save({ follow }))?.follow ?? null} />
        </SettingsSection>
      )}
      {settings?.enabled && (
        <SettingsSection title={t('sonjjNoteTasks.skip')} description={t('sonjjNoteTasks.skipDesc')}>
          <ExtraSkillFolders dirs={settings.skip} placeholder="notes/daily/TEMPLATE.md" addLabel={t('sonjjNoteTasks.addSkip')} onSave={async skip => (await save({ skip }))?.skip ?? null} />
        </SettingsSection>
      )}
    </>
  )
}
