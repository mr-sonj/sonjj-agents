import * as React from 'react'
import { InlineCode } from '../../components/markdown/CodeBlock'
import { describeFileLinkClick, type FileOpenHandler } from '../../components/markdown/link-target'
import { writtenFile } from './paths'

const PlainCode = React.createContext(false)

/** In here code never opens a file, and folders are no links: the text of a link, which has its own address, or of a note. */
export const NoFileCode = ({ children }: { children: React.ReactNode }) => <PlainCode.Provider value>{children}</PlainCode.Provider>

export const useIsPlain = () => React.useContext(PlainCode)

/** The end of dragging over text to copy it, or the second click on a word, is no wish to open. `detail`: 0 from the keyboard. */
export const isPicking = (detail: number, selection = window.getSelection()) => detail > 1 || (detail === 1 && !!selection && !selection.isCollapsed)

/** Code in a line of text, which opens the file or folder when it is the path of one. */
export function FileCode({ children, onFileClick }: { children?: React.ReactNode; onFileClick?: FileOpenHandler }) {
  const isPlain = useIsPlain()
  const target = !isPlain && onFileClick && typeof children === 'string' ? writtenFile(children) : null
  if (!target || !onFileClick) return <InlineCode>{children}</InlineCode>
  const open = (event: React.MouseEvent | React.KeyboardEvent) => {
    event.preventDefault()
    const { currentTarget, altKey } = event
    const { detail, clientY } = 'clientY' in event ? event : { detail: 0, clientY: 0 }
    if (isPicking(detail)) return
    onFileClick(target.path, { ...describeFileLinkClick({ currentTarget, altKey, detail, clientY }), line: target.line })
  }
  return (
    <a
      role="link"
      tabIndex={0}
      onClick={open}
      onKeyDown={event => { if (event.key === 'Enter') open(event) }}
      className="cursor-pointer text-accent decoration-accent/40 underline-offset-2 hover:underline"
    >
      <InlineCode>{children}</InlineCode>
    </a>
  )
}
