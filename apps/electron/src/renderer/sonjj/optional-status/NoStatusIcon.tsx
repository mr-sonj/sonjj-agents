import { MessageCircle } from 'lucide-react'

/** The status glyph of a chat without a status: a bubble, as Backlog already has the dashed circle. Takes no props: menus clone status icons with a `bare` prop. */
export function NoStatusIcon() {
  return <MessageCircle aria-hidden="true" className="h-3.5 w-3.5 text-tertiary" />
}
