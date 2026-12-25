'use client'

import { useReferenceActions } from './use-reference-actions.ts'
import { useReferenceDocuments } from './use-reference-documents.ts'

export function useReferenceWorkspace(base: string, assetsBase: string, modelsBase: string) {
  const documents = useReferenceDocuments(base, assetsBase, modelsBase)
  const actions = useReferenceActions(base, documents)
  return { ...documents, ...actions }
}

export type ReferenceWorkspaceController = ReturnType<typeof useReferenceWorkspace>
