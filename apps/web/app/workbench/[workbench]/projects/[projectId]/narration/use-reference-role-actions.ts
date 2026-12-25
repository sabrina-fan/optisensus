'use client'

import { useCallback } from 'react'
import {
  attachReference,
  completeReferenceUpload,
  createReferenceUpload,
  fetchReferenceReadGrant,
  removeReference,
} from '../../../../../../lib/jm-reference-client.ts'
import { referenceMutationNotice, referenceRemoveNotice } from '../../../../../../lib/jm-reference-form.ts'
import type {
  ReferenceCrop,
  ReferenceMutationResult,
  ReferenceRole,
  ReferenceTrim,
} from '../../../../../../lib/jm-reference-types.ts'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import { sha256HexOf, uploadParts } from '../../../../../../lib/narration-upload.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { ReferenceStorage } from './use-reference-storage.ts'

type RoleActionOptions = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  setBusy: (busy: boolean) => void
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  onTaskChanged: () => Promise<void>
}

type RoleMutationRunner = (
  role: ReferenceRole,
  work: () => Promise<ReferenceMutationResult>,
  noticeOf: (result: ReferenceMutationResult) => string,
) => Promise<void>

function useRoleMutation(storage: ReferenceStorage, options: RoleActionOptions): RoleMutationRunner {
  const { canWrite, currentTask, setBusy, setNotice, reloadTasks, onTaskChanged } = options
  return useCallback(
    async (
      role: ReferenceRole,
      work: () => Promise<ReferenceMutationResult>,
      noticeOf: (result: ReferenceMutationResult) => string,
    ): Promise<void> => {
      if (!canWrite || !currentTask) return
      setNotice(null)
      storage.setRoleErrors((previous) => ({ ...previous, [role]: null }))
      setBusy(true)
      try {
        const result = await work()
        storage.setState(result.state)
        storage.setLastResults((previous) => ({ ...previous, [role]: result }))
        storage.setPreviewUrls((previous) => {
          const next = { ...previous }
          delete next[role]
          return next
        })
        await onTaskChanged()
        await reloadTasks().catch(() => undefined)
        setNotice({ tone: 'ok', text: noticeOf(result) })
      } catch (mutationError: unknown) {
        const message = errorMessageOf(mutationError)
        storage.setRoleErrors((previous) => ({ ...previous, [role]: message }))
        setNotice({ tone: 'error', text: message })
      } finally {
        setBusy(false)
      }
    },
    [canWrite, currentTask, onTaskChanged, reloadTasks, setBusy, setNotice, storage],
  )
}

function useUploadAction(options: RoleActionOptions, runRoleMutation: RoleMutationRunner) {
  const { workspaceId, projectId, currentTask, canWrite } = options
  return useCallback(
    (role: ReferenceRole, file: File, crop: ReferenceCrop | null, trim: ReferenceTrim | null) => {
      if (!canWrite || !currentTask) return
      void runRoleMutation(
        role,
        async () => {
          const bytes = new Uint8Array(await file.arrayBuffer())
          const contentType = file.type.length > 0 ? file.type : 'application/octet-stream'
          const ticket = await createReferenceUpload(workspaceId, projectId, currentTask.id, role, {
            fileName: file.name,
            contentType,
            byteSize: bytes.byteLength,
          })
          const { uploadGrant } = ticket
          if (!uploadGrant) throw new Error('上传凭证缺失')
          await uploadParts(
            bytes,
            {
              partSizeBytes: ticket.partSizeBytes,
              partCount: ticket.partCount,
              contentType: ticket.contentType,
              uploadGrant,
            },
            '参考素材',
          )
          return completeReferenceUpload(workspaceId, projectId, currentTask.id, role, ticket.uploadId, {
            expectedVersion: currentTask.version,
            sha256: await sha256HexOf(bytes),
            crop,
            trim,
          })
        },
        (result) => referenceMutationNotice(role, result),
      )
    },
    [canWrite, currentTask, projectId, runRoleMutation, workspaceId],
  )
}

function useAttachRemoveActions(options: RoleActionOptions, runRoleMutation: RoleMutationRunner) {
  const { workspaceId, projectId, currentTask, canWrite } = options
  const attach = useCallback(
    (
      role: ReferenceRole,
      platformVersionId: string,
      crop: ReferenceCrop | null,
      trim: ReferenceTrim | null,
    ) => {
      if (!canWrite || !currentTask) return
      const task = currentTask
      void runRoleMutation(
        role,
        () =>
          attachReference(workspaceId, projectId, task.id, role, {
            expectedVersion: task.version,
            platformVersionId,
            crop,
            trim,
          }),
        (result) => referenceMutationNotice(role, result),
      )
    },
    [canWrite, currentTask, projectId, runRoleMutation, workspaceId],
  )
  const remove = useCallback(
    (role: ReferenceRole) => {
      if (!canWrite || !currentTask) return
      const task = currentTask
      void runRoleMutation(
        role,
        () => removeReference(workspaceId, projectId, task.id, role, { expectedVersion: task.version }),
        (result) => referenceRemoveNotice(role, result.taskVersion),
      )
    },
    [canWrite, currentTask, projectId, runRoleMutation, workspaceId],
  )
  return { attach, remove }
}

function usePreviewAction(storage: ReferenceStorage, options: RoleActionOptions) {
  const { workspaceId, projectId, currentTask, canWrite, setNotice } = options
  return useCallback(
    (role: ReferenceRole) => {
      if (!canWrite || !currentTask) return
      const task = currentTask
      setNotice(null)
      void fetchReferenceReadGrant(workspaceId, projectId, task.id, role)
        .then((grant) => {
          storage.setPreviewUrls((previous) => ({ ...previous, [role]: grant.url }))
        })
        .catch((grantError: unknown) => {
          const message = errorMessageOf(grantError)
          storage.setRoleErrors((previous) => ({ ...previous, [role]: message }))
          setNotice({ tone: 'error', text: message })
        })
    },
    [canWrite, currentTask, projectId, setNotice, storage, workspaceId],
  )
}

export function useReferenceRoleActions(storage: ReferenceStorage, options: RoleActionOptions) {
  const runRoleMutation = useRoleMutation(storage, options)
  const upload = useUploadAction(options, runRoleMutation)
  const { attach, remove } = useAttachRemoveActions(options, runRoleMutation)
  const preview = usePreviewAction(storage, options)
  return { upload, attach, remove, preview }
}
