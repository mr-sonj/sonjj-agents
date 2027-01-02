import { atom, useAtomValue } from 'jotai'
import { projectsAtom } from '@/atoms/projects'
import { cn } from '@/lib/utils'
import { tileColors } from './colors'

const tileColorsAtom = atom(get => tileColors(get(projectsAtom).map(({ config }) => config)))

/** The initial of a project on its color, the same wherever the project is shown. */
export function ProjectTile({ project, className }: { project: { id: string; name: string }; className?: string }) {
  const colors = useAtomValue(tileColorsAtom).get(project.id)
  return (
    <span
      aria-hidden
      className={cn('grid size-4 shrink-0 place-items-center rounded-xs text-[10px] leading-none font-medium', !colors && 'bg-fill-hover', className)}
      style={colors && { backgroundColor: colors.background, color: colors.text }}
    >
      {/* The file can be written by hand: a name can be a number */}
      {[...String(project.name).trim()][0]?.toUpperCase() ?? '?'}
    </span>
  )
}
