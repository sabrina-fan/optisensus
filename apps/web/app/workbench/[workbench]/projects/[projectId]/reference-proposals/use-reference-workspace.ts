'use client'

import { useReferenceActions } from './use-reference-actions.ts'
import { useReferenceDocuments } from './use-reference-documents.ts'
import { useReferenceRequestControl } from './reference-request-control.ts'

export function useReferenceWorkspace(base: string, assetsBase: string, modelsBase: string) {
  const control = useReferenceRequestControl(JSON.stringify([base, assetsBase, modelsBase]))
  const documents = useReferenceDocuments(base, assetsBase, modelsBase, control)
  const actions = useReferenceActions(base, documents, control)
  return { ...documents, ...actions }
}

export type ReferenceWorkspaceController = ReturnType<typeof useReferenceWorkspace>
