/** A piece of the editor drawn by React. */

import type { ReactNode } from 'react'
import { EditorView, WidgetType } from '@codemirror/view'
import { createRoot, type Root } from 'react-dom/client'

const drawn = new WeakMap<HTMLElement, { root: Root; sizes: ResizeObserver }>()

export abstract class ReactWidget extends WidgetType {
  protected abstract draw(view: EditorView, dom: HTMLElement): ReactNode

  toDOM(view: EditorView) {
    const dom = document.createElement('div')
    dom.className = 'cm-react-widget'
    // Its height is known only once React has drawn it, and changes with what is in it
    const sizes = new ResizeObserver(() => view.requestMeasure())
    sizes.observe(dom)
    const root = createRoot(dom)
    drawn.set(dom, { root, sizes })
    root.render(this.draw(view, dom))
    return dom
  }

  /** The same elements go on, so a field being typed in keeps the focus. */
  override updateDOM(dom: HTMLElement, view: EditorView) {
    const known = drawn.get(dom)
    known?.root.render(this.draw(view, dom))
    return !!known
  }

  override destroy(dom: HTMLElement) {
    const known = drawn.get(dom)
    drawn.delete(dom)
    known?.sizes.disconnect()
    // React may be drawing right now
    setTimeout(() => known?.root.unmount())
  }

  override ignoreEvent() { return true }
}

/**
 * A margin reaching out of it would not be measured, and clicks below would land a line off. The editor keeps line ends as
 * they are, which would show those between the elements.
 */
export const reactWidgetTheme = EditorView.theme({ '.cm-react-widget': { display: 'flow-root', padding: '0 20px', whiteSpace: 'normal' } })
