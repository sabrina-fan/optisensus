import { useEffect } from 'react'
import { readStoredRaw, writeStoredRaw } from './canvas-storage.ts'
import { parsePersistedCanvasLabDocument } from './persistence.ts'
import type { CanvasWorkspaceCore } from './use-canvas-workspace-core.ts'

export function useCanvasPersistence(core: CanvasWorkspaceCore): void {
  const { document, hydrated, replaceDocument, markHydrated, publishStatus } = core

  useEffect(() => {
    const stored = parsePersistedCanvasLabDocument(readStoredRaw())
    if (stored !== null) {
      replaceDocument(stored)
      publishStatus({ state: 'info', message: '已从本地存储恢复画布；编辑历史已重置。' })
    }
    markHydrated()
  }, [markHydrated, publishStatus, replaceDocument])

  useEffect(() => {
    if (!hydrated) {
      return
    }
    writeStoredRaw(document)
  }, [document, hydrated])
}
