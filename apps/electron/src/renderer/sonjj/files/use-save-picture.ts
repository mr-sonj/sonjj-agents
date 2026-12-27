import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { OpenFile } from './open-file'
import type { FilesStore } from './store'
import { errorText } from './use-files'

/** As the server has it */
const MAX_BYTES = 10 * 1024 * 1024

const base64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '')
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})

/** Save a picture for a note. Gives back the name to link it by. */
export function useSavePicture(note: OpenFile, store: FilesStore) {
  const { t } = useTranslation()
  return React.useCallback(async (file: File, name: string): Promise<string | null> => {
    try {
      if (file.size > MAX_BYTES) throw new Error(t('sonjjFiles.pictureTooLarge'))
      const { link } = await store.api('attach', { note: note.state.path, name, data: await base64(file) })
      void store.refresh()
      return link
    } catch (error) {
      toast.error(t('sonjjFiles.pictureFailed'), { description: errorText(error) })
      return null
    }
  }, [note, store, t])
}
