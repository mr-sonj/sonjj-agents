import { classifyFile } from '@craft-agent/ui'
import { getShownStore } from './store'

/** Open a file from elsewhere in the app, such as a link in the chat, in a tab. False when it is not text in the tree, or could not be seen there. */
export async function openInTab(path: string): Promise<boolean> {
  const store = getShownStore()
  const { type } = classifyFile(path)
  // A dialog, such as a full-screen preview, covers the tabs
  if (!store || type === 'image' || type === 'pdf' || document.querySelector('[role="dialog"]')) return false
  try {
    const root = await store.api('root', {})
    const found = root && await store.api('resolveLink', { from: root.path, target: path, byPath: true })
    return !!found && await store.open(found)
  } catch {
    return false
  }
}
