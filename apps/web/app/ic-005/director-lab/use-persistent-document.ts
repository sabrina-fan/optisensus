'use client'

import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { migrateActors } from './ue-migration.ts'
import { createInitialDocument } from './document.ts'
import type { LabDocument } from './model.ts'
import { loadLabState, saveLabState } from './persistence.ts'

export type PersistentDocument = {
  saveCapture?: (next: LabDocument) => Promise<void>
  document: LabDocument
  documentRef: MutableRefObject<LabDocument>
  commitDocument: (next: LabDocument) => void
  hydrated: boolean
  restored: boolean
  storageWarning: string | null
}

function localStore(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export function usePersistentDocument(scope: string): PersistentDocument {
  const [document, setDocument] = useState<LabDocument>(() => createInitialDocument())
  const documentRef = useRef(document)
  const [hydrated, setHydrated] = useState(false)
  const [restored, setRestored] = useState(false)
  const [loadWarning, setLoadWarning] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const commitDocument = (next: LabDocument): void => {
    documentRef.current = next
    setDocument(next)
  }

  useEffect(() => {
    const loaded = loadLabState(localStore(), scope)
    try {
      loaded.document = migrateActors(loaded.document, (message) => window.confirm(message))
    } catch (error) {
      setLoadWarning(error instanceof Error ? error.message : '旧工程迁移失败')
      return
    }
    documentRef.current = loaded.document
    setDocument(loaded.document)
    setRestored(loaded.restored)
    setLoadWarning(loaded.warning ?? null)
    setHydrated(true)
  }, [scope])

  useEffect(() => {
    if (!hydrated) return
    const result = saveLabState(localStore(), document, scope)
    setSaveError(result.ok ? null : `本地保存失败：${result.error ?? '未知错误'}`)
  }, [document, hydrated, scope])

  return {
    document,
    documentRef,
    commitDocument,
    hydrated,
    restored,
    storageWarning: saveError ?? loadWarning,
  }
}
