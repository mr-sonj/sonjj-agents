/**
 * AutoWorkingDirectoryFolders
 *
 * Everything about the workspace's auto working directory on one card: the switch
 * (`autoWorkingDirectory`), which model picks (the decision model when it is on, else the
 * connection's small model), whether that model also reads a new chat's message while it is written
 * (`autoWorkingDirectorySuggest`, shown only while it picks), and, while it is on, the folders the server finds below the working
 * directory (those holding an AGENTS.md): how many, and on a click a compact tree of their names, each
 * with its number of skills; what the model reads about a folder shows on hover. Nothing here is edited: the folders describe themselves
 * in their AGENTS.md.
 */

import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SettingsCard, SettingsRow, SettingsSection, SettingsToggle } from '@/components/settings'
import { DECISION_SETTINGS_CHANGED_EVENT } from '@/atoms/permission-modes'
import { WORKSPACE_SETTINGS_CHANGED_EVENT } from '@/context/AppShellContext'
import type { AutoWorkingDirectoryCandidate } from '../../../shared/types'
import { toFolderTree } from './auto-working-directory-tree'

export function AutoWorkingDirectoryFolders({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation()
  const [enabled, setEnabled] = useState(false)
  const [suggest, setSuggest] = useState(true)
  // The decision model is on and can be called: it picks, else the connection's small model
  const [usesJev, setUsesJev] = useState(false)
  const [candidates, setCandidates] = useState<AutoWorkingDirectoryCandidate[]>([])
  const [showFolders, setShowFolders] = useState(false)
  const [workingDirectory, setWorkingDirectory] = useState('')

  const load = useCallback(async () => {
    const settings = await window.electronAPI.getWorkspaceSettings(workspaceId)
    if (!settings) return
    setEnabled(settings.autoWorkingDirectory === true)
    setSuggest(settings.autoWorkingDirectorySuggest !== false)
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
      window.dispatchEvent(new CustomEvent(WORKSPACE_SETTINGS_CHANGED_EVENT, { detail: { workspaceId } }))
      // The server lists the folders only while the switch is on
      await load()
    } catch (error) {
      setEnabled(!checked)
      toast.error(t("settings.workspace.failedToSave", { setting: t("settings.workspace.autoWorkingDirectory") }), {
        description: error instanceof Error ? error.message : String(error),
      })
    }
  }, [workspaceId, load, t])

  const handleSuggestChange = useCallback(async (checked: boolean) => {
    setSuggest(checked)
    try {
      await window.electronAPI.updateWorkspaceSetting(workspaceId, 'autoWorkingDirectorySuggest', checked)
      window.dispatchEvent(new CustomEvent(WORKSPACE_SETTINGS_CHANGED_EVENT, { detail: { workspaceId } }))
    } catch (error) {
      setSuggest(!checked)
      toast.error(t("settings.workspace.failedToSave", { setting: t("settings.workspace.autoWorkingDirectorySuggest") }), {
        description: error instanceof Error ? error.message : String(error),
      })
    }
  }, [workspaceId, t])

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
        {enabled && usesJev && (
          <SettingsToggle
            label={t("settings.workspace.autoWorkingDirectorySuggest")}
            note={t("settings.workspace.autoWorkingDirectorySuggestNote")}
            checked={suggest}
            onCheckedChange={checked => { void handleSuggestChange(checked) }}
            inCard
          />
        )}
        {enabled && workingDirectory && candidates.length > 0 && (
          <SettingsRow
            label={t("settings.workspace.autoWorkingDirectoryFound", { count: candidates.length })}
            onClick={() => setShowFolders(open => !open)}
            inCard
          >
            <ChevronRight aria-hidden className={cn('h-4 w-4 text-tertiary transition-transform', showFolders && 'rotate-90')} />
          </SettingsRow>
        )}
        {enabled && workingDirectory && showFolders && candidates.length > 0 && (
          // Compact rows in a box of their own height, so a long list does not stretch the page.
          // Only the names: what the model reads about a folder shows on hover (its AGENTS.md has it all).
          <div className="max-h-80 overflow-y-auto py-1.5">
            {toFolderTree(candidates).map(({ item, depth, label }) => (
              <div
                key={item.path}
                className="flex items-center justify-between gap-4 px-3.5 py-0.5 text-label-sm"
                title={item.summary ? `${item.path}\n${item.summary}` : item.path}
              >
                <span className="font-mono truncate" style={{ paddingLeft: depth * 16 }}>{label}</span>
                {item.skills ? (
                  <span className="text-tertiary whitespace-nowrap">{t("settings.workspace.autoWorkingDirectorySkills", { count: item.skills })}</span>
                ) : null}
              </div>
            ))}
          </div>
        )}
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
