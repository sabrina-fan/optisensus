'use client'

import { useEditApprovalActions } from './use-edit-approval-actions.ts'
import { useEditApprovalDocuments } from './use-edit-approval-documents.ts'

export function useEditApprovalWorkspace(base: string) {
  const documents = useEditApprovalDocuments(base)
  const actions = useEditApprovalActions(base, documents)
  return { ...documents, ...actions }
}
