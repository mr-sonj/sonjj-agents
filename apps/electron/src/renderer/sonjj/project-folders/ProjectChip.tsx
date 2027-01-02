import * as React from 'react'
import { ChevronDown, FolderKanban, SquareArrowOutUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SessionMeta } from '@/atoms/sessions'
import { ProjectMenuItems } from '@/components/app-shell/ProjectMenuItems'
import { DropdownMenu, DropdownMenuTrigger, StyledDropdownMenuContent, StyledDropdownMenuItem, StyledDropdownMenuSeparator } from '@/components/ui/styled-dropdown'
import { useAppShellContext } from '@/context/AppShellContext'
import { navigate, routes } from '@/lib/navigate'
import { cn } from '@/lib/utils'
import { hasMessagesMeta } from '@/utils/session'
import { ProjectTile } from '../project-tiles'

/** The chat's project next to its title, to see, change or open. A chat without one says so only while it is new. */
export function ProjectChip({ item }: { item: SessionMeta }) {
  const { t } = useTranslation()
  const { projectMenuOptions: projects = [], onSetSessionProjects } = useAppShellContext()
  const project = projects.find(({ id }) => id === item.projectId)
  if (!onSetSessionProjects || projects.length === 0 || (!project && hasMessagesMeta(item))) return null

  const name = project?.name ?? t('sessionMenu.noProject')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={project ? t('sonjjProject.inProject', { name }) : name}
          className={cn(
            'titlebar-no-drag inline-flex h-control-sm min-w-20 max-w-48 shrink-[20] items-center gap-1 rounded-full px-2 text-label-sm font-medium ring-1 ring-inset ring-border',
            'hover:bg-fill-hover data-[state=open]:bg-fill-hover',
            project ? 'text-secondary' : 'text-tertiary',
          )}
        >
          {project ? <ProjectTile project={project} className="size-3.5 text-[9px]" /> : <FolderKanban aria-hidden className="size-3.5 shrink-0" />}
          <span className="truncate">{name}</span>
          <ChevronDown aria-hidden className="size-3 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <StyledDropdownMenuContent align="start" sideOffset={6}>
        {project && (
          <>
            <StyledDropdownMenuItem onClick={() => navigate(routes.view.projects(project.slug))}>
              <SquareArrowOutUpRight className="h-3.5 w-3.5" />
              <span className="flex-1">{t('sonjjProject.open')}</span>
            </StyledDropdownMenuItem>
            <StyledDropdownMenuSeparator />
          </>
        )}
        <ProjectMenuItems
          projects={projects}
          activeProjectId={project?.id ?? null}
          onSelect={projectId => onSetSessionProjects([item.id], projectId)}
          menu={{ MenuItem: StyledDropdownMenuItem, Separator: StyledDropdownMenuSeparator }}
        />
      </StyledDropdownMenuContent>
    </DropdownMenu>
  )
}
