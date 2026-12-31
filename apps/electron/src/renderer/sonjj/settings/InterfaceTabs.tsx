/** Switches between the settings pages behind the one *Interface* item of the menus. */

import { useTranslation } from 'react-i18next'
import { SettingsSegmentedControl } from '@/components/settings/SettingsSegmentedControl'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '../../../shared/routes'
import { getSettingsPage, INTERFACE_PAGES, type InterfacePage } from '../../../shared/settings-registry'

export function InterfaceTabs({ page }: { page: InterfacePage }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  return (
    <SettingsSegmentedControl
      className="mb-5"
      aria-label={t('sonjjSettings.interface')}
      value={page}
      onValueChange={next => navigate(routes.view.settings(next))}
      options={INTERFACE_PAGES.map(id => ({ value: id, label: t(getSettingsPage(id).labelKey) }))}
    />
  )
}
