import { expect, test } from 'bun:test'
import { SETTINGS_ITEMS } from '../../../shared/menu-schema'
import { INTERFACE_PAGES, isValidSettingsSubpage, menuPageOf, SETTINGS_PAGES } from '../../../shared/settings-registry'

test('the interface pages are one item in the menus and keep their routes', () => {
  const ids = SETTINGS_ITEMS.map(item => item.id)
  expect(ids.filter(id => (INTERFACE_PAGES as readonly string[]).includes(id))).toEqual(['appearance'])
  expect(SETTINGS_ITEMS.find(item => item.id === 'appearance')?.labelKey).toBe('sonjjSettings.interface')
  expect(INTERFACE_PAGES.every(isValidSettingsSubpage)).toBe(true)
})

test('every page has a menu item to show as selected', () => {
  const ids = SETTINGS_ITEMS.map(item => item.id)
  // The server page can be turned off as a whole
  for (const { id } of SETTINGS_PAGES) if (id !== 'server') expect(ids).toContain(menuPageOf(id))
})
