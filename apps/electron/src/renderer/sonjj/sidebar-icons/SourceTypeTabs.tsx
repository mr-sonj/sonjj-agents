import { useTranslation } from 'react-i18next'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { navigate, routes } from '@/lib/navigate'
import type { LoadedSource, SourceFilter } from '../../../shared/types'
import { sourceTypes } from './source-types'

const TYPES = {
  api: { label: 'sourcesList.typeApi', title: 'sidebar.apis', route: routes.view.sourcesApi },
  mcp: { label: 'sourcesList.typeMcp', title: 'sidebar.mcps', route: routes.view.sourcesMcp },
  local: { label: 'sourcesList.typeLocal', title: 'sidebar.localFolders', route: routes.view.sourcesLocal },
}

/** APIs, MCPs and local folders, above the list of sources. */
export function SourceTypeTabs({ sources, filter }: { sources: LoadedSource[]; filter?: SourceFilter | null }) {
  const { t } = useTranslation()
  const types = sourceTypes(sources, filter?.sourceType)
  if (types.length === 0) return null
  const tab = (value: string, label: string, title: string, count: number) => (
    <TabsTrigger key={value} value={value} title={title} className="min-w-0 flex-auto gap-1 px-1.5">
      <span className="truncate">{label}</span>
      <span className="text-tertiary tabular-nums">{count}</span>
    </TabsTrigger>
  )
  return (
    <Tabs
      value={filter?.sourceType ?? 'all'}
      onValueChange={value => navigate(value === 'all' ? routes.view.sources() : TYPES[value as keyof typeof TYPES].route())}
      className="shrink-0 px-2.5 pb-1.5"
    >
      <TabsList className="flex w-full">
        {tab('all', t('sonjjSidebarIcons.all'), t('sidebar.sources'), sources.length)}
        {types.map(({ type, count }) => tab(type, t(TYPES[type].label), t(TYPES[type].title), count))}
      </TabsList>
    </Tabs>
  )
}
