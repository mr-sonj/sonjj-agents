import { expect, it } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { EntityList, type EntityListGroup } from '@/components/ui/entity-list'

/** The header is a context menu trigger, marked with data-state, only when it has a menu */
const hasMenu = (group: Partial<EntityListGroup<string>>) => {
  const html = renderToStaticMarkup(
    <EntityList<string>
      groups={[{ key: 'unread-yes', label: 'Unread', items: [], ...group }]}
      getKey={item => item}
      renderItem={item => item}
      groupMenu={() => 'Delete'}
    />,
  )
  return /data-slot="list-group-header"[^>]*data-state|data-state[^>]*data-slot="list-group-header"/.test(html)
}

it('offers to delete the chats of a group only when it has some', () => {
  expect(hasMenu({ items: ['a'] })).toBe(true)
  expect(hasMenu({ collapsedCount: 3 })).toBe(true)
  expect(hasMenu({})).toBe(false)
})
