import type { LoadedSource, SourceFilter } from '../../../shared/types'

export type SourceType = SourceFilter['sourceType']

const TYPES: SourceType[] = ['api', 'mcp', 'local']

/** The types to filter the sources by, with their counts. Empty when there is nothing to choose between. */
export function sourceTypes(sources: Pick<LoadedSource, 'config'>[], listed?: SourceType): { type: SourceType; count: number }[] {
  const types = TYPES
    .map(type => ({ type, count: sources.filter(source => source.config.type === type).length }))
    .filter(({ type, count }) => count > 0 || type === listed)
  return types.length > 1 || listed ? types : []
}
