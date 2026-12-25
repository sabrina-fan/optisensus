'use client'

import { useCallback } from 'react'
import type { ReferenceRole } from '../../../../../../lib/jm-reference-types.ts'
import type { NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { ReferenceStorage } from './use-reference-storage.ts'

type ReferenceNoticesOptions = {
  setNotice: (notice: NarrationNotice | null) => void
}

export function useReferenceNotices(storage: ReferenceStorage, options: ReferenceNoticesOptions) {
  const { setNotice } = options
  const reportError = useCallback(
    (role: ReferenceRole, message: string) => {
      storage.setRoleErrors((previous) => ({ ...previous, [role]: message }))
      setNotice({ tone: 'error', text: message })
    },
    [setNotice, storage],
  )
  const reportWardrobeError = useCallback(
    (message: string) => {
      storage.setWardrobeError(message)
      setNotice({ tone: 'error', text: message })
    },
    [setNotice, storage],
  )
  const reportCopyError = useCallback(
    (message: string) => {
      storage.setCopyError(message)
      setNotice({ tone: 'error', text: message })
    },
    [setNotice, storage],
  )
  return { reportError, reportWardrobeError, reportCopyError }
}
