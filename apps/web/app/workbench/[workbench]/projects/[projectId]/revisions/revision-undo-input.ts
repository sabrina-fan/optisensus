'use client'

import { useState } from 'react'

export function useRevisionUndoInput(onUndo: (reason: string) => Promise<boolean>) {
  const [reason, setReason] = useState('')
  const undo = async (): Promise<void> => {
    const requested = reason
    if (await onUndo(requested)) {
      setReason((current) => (current === requested ? '' : current))
    }
  }
  return { reason, setReason, undo }
}
