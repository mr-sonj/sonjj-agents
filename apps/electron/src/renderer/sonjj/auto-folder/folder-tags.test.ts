import { describe, expect, it } from 'bun:test'
import type { FolderSuggestions } from '@craft-agent/shared/protocol'
import { folderTags } from './folder-tags'

const suggestions = (extra: Partial<FolderSuggestions> = {}): FolderSuggestions => ({ mode: 'auto', root: '/w', auto: null, likely: [], recent: [], ...extra })
const brief = (s: FolderSuggestions, workingDirectory = '/w') => folderTags(s, workingDirectory).map(tag => `${tag.kind}:${tag.path}${tag.selected ? '*' : ''}`)

describe('folderTags', () => {
  it('lists likely folders, then recent ones, then the root, each folder once', () => {
    expect(brief(suggestions({ auto: '/w/a', likely: ['/w/a', '/w/b'], recent: ['/w/b', '/w/c'] })))
      .toEqual(['likely:/w/a*', 'likely:/w/b', 'recent:/w/c', 'root:/w'])
  })

  it('puts the automatic folder first when a path or a task folder decided it, at most three likely', () => {
    expect(brief(suggestions({ auto: '/w/a/task', likely: ['/w/a', '/w/b', '/w/c'] })))
      .toEqual(['likely:/w/a/task*', 'likely:/w/a', 'likely:/w/b', 'root:/w'])
  })

  it('shows the root only when Auto left it, or when the user picked it', () => {
    expect(brief(suggestions({ recent: ['/w/c'] }))).toEqual(['recent:/w/c'])
    expect(brief(suggestions({ auto: '/w', likely: ['/w/a'] }))).toEqual(['likely:/w/a'])
    expect(brief(suggestions({ mode: 'picked', likely: ['/w/a'] }), '/w/')).toEqual(['likely:/w/a', 'root:/w*'])
    expect(brief(suggestions({ mode: 'picked', likely: ['/w/a'] }), '/w/a')).toEqual(['likely:/w/a*'])
  })

  it('names a folder by its last part, with the parent when two share it', () => {
    const labels = (paths: string[]) => folderTags(suggestions({ likely: paths }), '/w').map(tag => tag.label)
    expect(labels(['/w/pub/store', '/w/plans/store', '/w/garden'])).toEqual(['pub/store', 'plans/store', 'garden'])
    expect(labels(['C:\\w\\garden'])).toEqual(['garden'])
  })
})
