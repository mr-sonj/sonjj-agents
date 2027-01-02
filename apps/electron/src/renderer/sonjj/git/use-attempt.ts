import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { nameOf } from '../files/paths'
import { errorText } from '../files/use-files'
import { UnsavedError } from './store'

/** Does something, and says so when it fails. `title`: what could not be done */
export function useAttempt() {
  const { t } = useTranslation()
  return React.useCallback(async (title: string, action: () => Promise<unknown>) => {
    try {
      await action()
    } catch (error) {
      toast.error(title, { description: error instanceof UnsavedError ? t('sonjjFiles.unsavedTitle', { name: nameOf(error.path) }) : errorText(error) })
    }
  }, [t])
}
