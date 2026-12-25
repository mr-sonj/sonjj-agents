/** What a project's page shows when its content is in a folder of the user's own. */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { FileText, Folder } from 'lucide-react'
import type { LoadedProject } from '@craft-agent/shared/projects/types'
import type { ProjectFolderInfo } from '@craft-agent/shared/sonjj/project-folders/types'
import { Info_Section } from '@/components/info'
import { Button } from '@/components/ui/button'
import { useActiveWorkspace, useAppShellContext } from '@/context/AppShellContext'

export function MissingFolderNote({ project }: { project: LoadedProject }) {
  const { t } = useTranslation()
  if (!project.contentFolderMissing) return null
  return (
    <p role="alert" className="text-label text-destructive [overflow-wrap:anywhere]">
      {t('projectFolders.folderMissing', { path: project.contentFolder })}
    </p>
  )
}

/** AGENTS.md in the place of Details, read-only: the file is the one copy. */
export function ProjectGuideField({ info }: { info: ProjectFolderInfo | null }) {
  const { t } = useTranslation()
  const { onOpenFile } = useAppShellContext()
  if (!info) return null
  const guide = info.guide
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-label font-medium text-foreground">{t('projectFolders.guide')}</span>
        {guide && (
          <Button size="md" variant="secondary" onClick={() => onOpenFile(guide.path)}>
            <FileText className="size-3.5" />
            {t('projectFolders.openGuide')}
          </Button>
        )}
      </div>
      {guide && (
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-fill-hover px-3 py-2 font-mono text-mono-ui text-secondary [overflow-wrap:anywhere]">
          {guide.content}
        </pre>
      )}
      <div className="mt-1 text-label-sm text-tertiary">
        {!guide ? t('projectFolders.noGuide') : guide.truncated ? t('projectFolders.guideCut') : t('projectFolders.guideHint')}
      </div>
    </div>
  )
}

/** The folders in assets, above the files; their files are not listed, so a click opens the folder, unless it is on another computer. */
export function AssetFolders({ info }: { info: ProjectFolderInfo | null }) {
  const { onOpenFile } = useAppShellContext()
  const remote = !!useActiveWorkspace()?.remoteServer
  if (!info?.assetFolders?.length) return null
  return (
    <ul className="divide-y divide-separator border-b border-separator last:border-b-0">
      {info.assetFolders.map(folder => (
        <li key={folder.name}>
          <button
            type="button"
            disabled={remote}
            className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2 text-left text-label text-foreground -outline-offset-2 transition-colors duration-micro ease-out-subtle enabled:hover:bg-fill-hover enabled:hover:duration-instant"
            onClick={() => onOpenFile(folder.path)}
          >
            <Folder className="size-3.5 shrink-0 text-tertiary" />
            <span className="truncate">{folder.name}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

export function ProjectSkillsSection({ info }: { info: ProjectFolderInfo | null }) {
  const { t } = useTranslation()
  const { onOpenFile } = useAppShellContext()
  if (!info) return null
  return (
    <Info_Section title={t('projectFolders.skills')} description={t('projectFolders.skillsDesc')}>
      {info.skills.length === 0 ? (
        <div className="px-3.5 py-6 text-label text-tertiary">{t('projectFolders.noSkills')}</div>
      ) : (
        <ul className="divide-y divide-separator">
          {info.skills.map(skill => (
            <li key={skill.slug}>
              <button
                type="button"
                className="block min-h-11 w-full px-3.5 py-2 text-left -outline-offset-2 transition-colors duration-micro ease-out-subtle hover:bg-fill-hover hover:duration-instant"
                onClick={() => onOpenFile(skill.path)}
              >
                <span className="block truncate text-label text-foreground">{skill.name}</span>
                <span className="block truncate text-label-sm text-tertiary">{skill.description}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Info_Section>
  )
}
