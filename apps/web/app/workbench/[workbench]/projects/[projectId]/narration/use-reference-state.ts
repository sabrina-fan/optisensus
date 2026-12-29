'use client'

import type {
  AppearanceCopyRequest,
  ReferenceCrop,
  ReferenceMutationResult,
  ReferenceRole,
  ReferenceState,
  ReferenceTrim,
  WardrobeExtractionResult,
} from '../../../../../../lib/jm-reference-types.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { AuthoringScope } from './authoring-scope.ts'
import { useReferenceCopyAction } from './use-reference-copy.ts'
import { useReferenceLoad } from './use-reference-load.ts'
import { useReferenceNotices } from './use-reference-notices.ts'
import { useReferenceReconfirmAction } from './use-reference-reconfirm.ts'
import { useReferenceRoleActions } from './use-reference-role-actions.ts'
import { useReferenceStorage, type RoleErrors } from './use-reference-storage.ts'
import { useReferenceWardrobeActions } from './use-reference-wardrobe-actions.ts'

export type ReferenceEditorOptions = {
  authoring: AuthoringScope
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  setBusy: (busy: boolean) => void
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  onTaskChanged: () => Promise<void>
  onCopiedTask: (task: JmTask) => Promise<void>
}

export type ReferenceEditorState = {
  locked: boolean
  state: ReferenceState | null
  loading: boolean
  error: string | null
  roleErrors: RoleErrors
  lastResults: Partial<Record<ReferenceRole, ReferenceMutationResult>>
  previewUrls: Partial<Record<ReferenceRole, string>>
  wardrobeError: string | null
  wardrobeLastResult: WardrobeExtractionResult | null
  wardrobePreviewUrl: string | null
  copyError: string | null
  reconfirmError: string | null
  refresh: () => void
  reportError: (role: ReferenceRole, message: string) => void
  reportWardrobeError: (message: string) => void
  reportCopyError: (message: string) => void
  upload: (role: ReferenceRole, file: File, crop: ReferenceCrop | null, trim: ReferenceTrim | null) => void
  attach: (
    role: ReferenceRole,
    platformVersionId: string,
    crop: ReferenceCrop | null,
    trim: ReferenceTrim | null,
  ) => void
  remove: (role: ReferenceRole) => void
  preview: (role: ReferenceRole) => void
  extractWardrobe: (crop: ReferenceCrop | null) => void
  previewWardrobe: () => void
  reconfirm: () => void
  copy: (input: { name: string | null; segmentOutfits: AppearanceCopyRequest['segmentOutfits'] }) => void
}

export function useReferenceState(options: ReferenceEditorOptions): ReferenceEditorState {
  const storage = useReferenceStorage()
  useReferenceLoad(storage, options)
  const notices = useReferenceNotices(storage, options)
  const roleActions = useReferenceRoleActions(storage, options)
  const wardrobeActions = useReferenceWardrobeActions(storage, options)
  const reconfirm = useReferenceReconfirmAction(storage, options)
  const copy = useReferenceCopyAction(storage, options)
  return {
    state: storage.state,
    loading: storage.loading,
    error: storage.error,
    roleErrors: storage.roleErrors,
    lastResults: storage.lastResults,
    previewUrls: storage.previewUrls,
    wardrobeError: storage.wardrobeError,
    wardrobeLastResult: storage.wardrobeLastResult,
    wardrobePreviewUrl: storage.wardrobePreviewUrl,
    copyError: storage.copyError,
    reconfirmError: storage.reconfirmError,
    refresh: storage.refresh,
    ...notices,
    ...roleActions,
    ...wardrobeActions,
    reconfirm,
    copy,
  }
}
