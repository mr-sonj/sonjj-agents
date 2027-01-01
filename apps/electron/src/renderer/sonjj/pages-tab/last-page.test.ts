import { expect, it } from 'bun:test'
import type { LoadedPage } from '@craft-agent/shared/pages/types'
import { pageToReopen } from './last-page'

const pages = (...slugs: string[]) => slugs.map(slug => ({ config: { slug } }) as Pick<LoadedPage, 'config'>)

it('opens the last page again', () => {
  expect(pageToReopen({ workspaceId: 'w', slug: 'sales' }, 'w', pages('home', 'sales'))).toBe('sales')
})
it('opens the library when that was shown last, or nothing was', () => {
  expect(pageToReopen({ workspaceId: 'w' }, 'w', pages('sales'))).toBeUndefined()
  expect(pageToReopen(null, 'w', pages('sales'))).toBeUndefined()
})
it('opens the library when the page is gone or belongs to another workspace', () => {
  expect(pageToReopen({ workspaceId: 'w', slug: 'sales' }, 'w', pages('home'))).toBeUndefined()
  expect(pageToReopen({ workspaceId: 'w', slug: 'sales' }, 'other', pages('sales'))).toBeUndefined()
})
