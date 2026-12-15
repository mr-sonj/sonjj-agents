/**
 * AutoWorkingDirectoryFolders
 *
 * Everything about the workspace's auto working directory on one card: the switch
 * (`autoWorkingDirectory`), which model picks (the decision model when it is on, else the
 * connection's small model), and, while it is on, the folders the server finds below the working
 * directory (those holding an AGENTS.md) as a tree, each with what the model reads about it and its
 * number of skills. Nothing here is edited: the folders describe themselves in their AGENTS.md.
 */

import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { SettingsCard, SettingsRow, SettingsSection, SettingsToggle } from '@/components/settings'
import { DECISION_SETTINGS_CHANGED_EVENT } from '@/atoms/permission-modes'
import type { AutoWorkingDirectoryCandidate } from '../../../shared/types'
import { toFolderTree } from './auto-working-directory-tree'

export function AutoWorkingDirectoryFolders({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation()
  const [enabled, setEnabled] = useState(false)
  // The decision model is on and can be called: it picks, else the connection's small model
  const [usesJev, setUsesJev] = useState(false)
  const [candidates, setCandidates] = useState<AutoWorkingDirectoryCandidate[]>([])
  const [workingDirectory, setWorkingDirectory] = useState('')

  const load = useCallback(async () => {
    const settings = await window.electronAPI.getWorkspaceSettings(workspaceId)
    if (!settings) return
    setEnabled(settings.autoWorkingDirectory === true)
    setCandidates(settings.autoWorkingDirectoryCandidates ?? [])
    setWorkingDirectory(settings.workingDirectory ?? '')
  }, [workspaceId])

  useEffect(() => {
    load().catch(error => console.error('Failed to load the auto working directory settings:', error))
  }, [load])

  // Which model picks, kept current when the AI settings page saves decision model settings
  useEffect(() => {
    if (typeof window.electronAPI?.getDecisionLayerStatus !== 'function') return
    let cancelled = false
    const refresh = () => {
      window.electronAPI.getDecisionLayerStatus().then((status) => {
        // As the server resolves it: a chosen connection must still be a usable gateway connection
        // (no fallback to a provider key); otherwise the provider needs a key, unless it is keyless.
        const { settings } = status
        const preset = status.presets.find(p => p.id === settings.provider)
        const hasKey = settings.connectionSlug
          ? status.reusableConnections.some(c => c.slug === settings.connectionSlug)
          : status.providersWithKey.includes(settings.provider) || preset?.requiresKey === false
        if (!cancelled) setUsesJev(settings.enabled && hasKey)
      }).catch(error => console.error('Failed to load the decision model status:', error))
    }
    refresh()
    window.addEventListener(DECISION_SETTINGS_CHANGED_EVENT, refresh)
    return () => {
      cancelled = true
      window.removeEventListener(DECISION_SETTINGS_CHANGED_EVENT, refresh)
    }
  }, [])

  const handleEnabledChange = useCallback(async (checked: boolean) => {
    setEnabled(checked)
    try {
      await window.electronAPI.updateWorkspaceSetting(workspaceId, 'autoWorkingDirectory', checked)
      // The server lists the folders only while the switch is on
      await load()
    } catch (error) {
      setEnabled(!checked)
      toast.error(t("settings.workspace.failedToSave", { setting: t("settings.workspace.autoWorkingDirectory") }), {
        description: error instanceof Error ? error.message : String(error),
      })
    }
  }, [workspaceId, load, t])

  return (
    <SettingsSection
      title={t("settings.workspace.autoWorkingDirectory")}
      description={t("settings.workspace.autoWorkingDirectoryDesc")}
    >
      <SettingsCard>
        <SettingsToggle
          label={t("settings.workspace.autoWorkingDirectoryToggle")}
          note={enabled ? (usesJev ? t("settings.workspace.autoWorkingDirectoryViaJev") : t("settings.workspace.autoWorkingDirectoryViaMiniModel")) : undefined}
          checked={enabled}
          onCheckedChange={checked => { void handleEnabledChange(checked) }}
          inCard
        />
        {enabled && workingDirectory && toFolderTree(candidates).map(({ item, depth, label }) => (
          <SettingsRow
            key={item.path}
            label={<div style={{ paddingLeft: depth * 16 }}><span className="font-mono" title={item.path}>{label}</span></div>}
            description={
              <div style={{ paddingLeft: depth * 16 }}>
                {item.summary || <span className="text-tertiary">{t("settings.workspace.autoWorkingDirectoryPathOnly")}</span>}
              </div>
            }
            inCard
          >
            {item.skills ? (
              <span className="text-label-sm text-tertiary whitespace-nowrap">{t("settings.workspace.autoWorkingDirectorySkills", { count: item.skills })}</span>
            ) : null}
          </SettingsRow>
        ))}
      </SettingsCard>
      {!workingDirectory && (
        <p className="mt-1 text-label-sm text-tertiary">{t("settings.workspace.autoWorkingDirectoryNoRoot")}</p>
      )}
      {enabled && workingDirectory && candidates.length === 0 && (
        <p className="mt-1 text-label-sm text-tertiary">{t("settings.workspace.autoWorkingDirectoryNoFolders")}</p>
      )}
    </SettingsSection>
  )
}
