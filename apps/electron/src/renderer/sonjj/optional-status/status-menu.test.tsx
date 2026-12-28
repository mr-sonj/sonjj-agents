import { expect, it } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { SessionStatusMenu } from '@/components/ui/session-status-menu'
import { NoStatusIcon } from './NoStatusIcon'

const menu = (icon?: React.ReactNode) =>
  renderToStaticMarkup(<SessionStatusMenu activeState="" onSelect={() => {}} onClear={() => {}} clearLabel="No status" clearIcon={icon} />)

it('shows No status with its own icon, and other clear items with the ban sign', () => {
  expect(menu(<NoStatusIcon />)).toContain('lucide-message-circle')
  expect(menu(<NoStatusIcon />)).not.toContain('lucide-ban')
  expect(menu()).toContain('lucide-ban')
})
