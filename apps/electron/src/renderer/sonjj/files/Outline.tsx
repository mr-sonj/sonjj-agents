/** The headings of a note, to go to one of them. */

import * as React from 'react'
import { ListTree } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { headingsOf, type Heading } from './headings'
import type { OpenFile } from './open-file'

export function Outline({ file, onGo }: { file: OpenFile; onGo: () => void }) {
  const { t } = useTranslation()
  // As they are when it is opened
  const [headings, setHeadings] = React.useState<Heading[] | null>(null)
  const gone = React.useRef(false)
  const top = Math.min(...(headings ?? []).map(({ level }) => level))
  return (
    <Popover open={headings !== null} onOpenChange={isOpen => { gone.current = false; setHeadings(isOpen ? headingsOf(file.state.text) : null) }}>
      <PopoverTrigger asChild>
        <HeaderIconButton className="bg-floating shadow-elev-1" icon={<ListTree className="h-4 w-4" />} aria-label={t('sonjjFiles.outline')} title={t('sonjjFiles.outline')} />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        className="max-h-96 overflow-y-auto p-1"
        // The keyboard goes to the text, not back to the button
        onCloseAutoFocus={event => { if (gone.current) event.preventDefault() }}
      >
        {headings?.length === 0 && <p className="px-2 py-1 text-label-sm text-tertiary">{t('sonjjFiles.noHeadings')}</p>}
        {headings?.map(({ title, level, line }, i) => (
          <button
            key={line}
            type="button"
            title={title}
            style={{ paddingLeft: 8 + (level - top) * 14 }}
            onClick={() => {
              gone.current = true
              setHeadings(null)
              file.goTo({ heading: title, index: i })
              onGo()
            }}
            className="block w-full truncate rounded-md py-1 pr-2 text-left text-label text-secondary outline-none hover:bg-fill-hover hover:text-foreground focus-visible:bg-fill-hover"
          >
            {title}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}
