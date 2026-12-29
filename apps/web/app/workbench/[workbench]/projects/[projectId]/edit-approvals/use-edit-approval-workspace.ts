'use client'

import { useEditApprovalActions } from './use-edit-approval-actions.ts'
import { useEditApprovalDocuments } from './use-edit-approval-documents.ts'
import { useEditApprovalRequestControl } from './edit-approval-request-control.ts'

export function useEditApprovalWorkspace(base: string) {
  const control = useEditApprovalRequestControl(base)
  const documents = useEditApprovalDocuments(base, control)
  const actions = useEditApprovalActions(base, documents, control)
  return { ...documents, ...actions }
}
