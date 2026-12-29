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
import { uploadParts } from '../../../../../../lib/narration-upload.ts'
import { sha256OfBlob } from '../../../../../../lib/upload-stream.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { ReferenceStorage } from './use-reference-storage.ts'
import { runAuthoringTask, type AuthoringLease, type AuthoringScope } from './authoring-scope.ts'

type RoleActionOptions = {
  authoring: AuthoringScope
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
  work: (lease: AuthoringLease) => Promise<ReferenceMutationResult>,
  noticeOf: (result: ReferenceMutationResult) => string,
) => Promise<void>

function useRoleMutation(storage: ReferenceStorage, options: RoleActionOptions): RoleMutationRunner {
  const { authoring, canWrite, currentTask, setBusy, setNotice, reloadTasks, onTaskChanged } = options
  return useCallback(
    async (
      role: ReferenceRole,
      work: (lease: AuthoringLease) => Promise<ReferenceMutationResult>,
      noticeOf: (result: ReferenceMutationResult) => string,
    ): Promise<void> => {
      if (!canWrite || !currentTask) return
      await runAuthoringTask({
        scope: authoring,
        key: `reference-${role}`,
        exclusive: true,
        start: () => {
          setNotice(null)
          storage.setRoleErrors((previous) => ({ ...previous, [role]: null }))
          setBusy(true)
        },
        work,
        success: async (result, lease) => {
          storage.setState(result.state)
          storage.setLastResults((previous) => ({ ...previous, [role]: result }))
          storage.setPreviewUrls((previous) => {
            const next = { ...previous }
            delete next[role]
            return next
          })
          await onTaskChanged()
          if (!authoring.isActive(lease)) return
          await reloadTasks().catch(() => undefined)
          if (!authoring.isActive(lease)) return
          setNotice({ tone: 'ok', text: noticeOf(result) })
        },
        failure: (mutationError) => {
          const message = errorMessageOf(mutationError)
          storage.setRoleErrors((previous) => ({ ...previous, [role]: message }))
          setNotice({ tone: 'error', text: message })
        },
        finish: () => setBusy(false),
      })
    },
    [authoring, canWrite, currentTask, onTaskChanged, reloadTasks, setBusy, setNotice, storage],
  )
}

function useUploadAction(options: RoleActionOptions, runRoleMutation: RoleMutationRunner) {
  const { authoring, workspaceId, projectId, currentTask, canWrite } = options
  return useCallback(
    (role: ReferenceRole, file: File, crop: ReferenceCrop | null, trim: ReferenceTrim | null) => {
      if (!canWrite || !currentTask) return
      void runRoleMutation(
        role,
        async (lease) => {
          const contentType = file.type.length > 0 ? file.type : 'application/octet-stream'
          const ticket = await createReferenceUpload(workspaceId, projectId, currentTask.id, role, {
            fileName: file.name,
            contentType,
            byteSize: file.size,
          })
          if (!authoring.isActive(lease)) throw new Error('任务已切换')
          const { uploadGrant } = ticket
          if (!uploadGrant) throw new Error('上传凭证缺失')
          await uploadParts(
            file,
            {
              partSizeBytes: ticket.partSizeBytes,
              partCount: ticket.partCount,
              contentType: ticket.contentType,
              uploadGrant,
            },
            '参考素材',
          )
          if (!authoring.isActive(lease)) throw new Error('任务已切换')
          return completeReferenceUpload(workspaceId, projectId, currentTask.id, role, ticket.uploadId, {
            expectedVersion: currentTask.version,
            sha256: await sha256OfBlob(file),
            crop,
            trim,
          })
        },
        (result) => referenceMutationNotice(role, result),
      )
    },
    [authoring, canWrite, currentTask, projectId, runRoleMutation, workspaceId],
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
  const { authoring, workspaceId, projectId, currentTask, canWrite, setNotice } = options
  return useCallback(
    (role: ReferenceRole) => {
      if (!canWrite || !currentTask) return
      const task = currentTask
      setNotice(null)
      const request = storage.previewRequests.begin()
      const ticket = authoring.capture()
      const current = () =>
        authoring.isCurrent(ticket) && authoring.isTask(task.id) && storage.previewRequests.isCurrent(request)
      void fetchReferenceReadGrant(workspaceId, projectId, task.id, role)
        .then((grant) => {
          if (current()) storage.setPreviewUrls((previous) => ({ ...previous, [role]: grant.url }))
        })
        .catch((grantError: unknown) => {
          if (!current()) return
          const message = errorMessageOf(grantError)
          storage.setRoleErrors((previous) => ({ ...previous, [role]: message }))
          setNotice({ tone: 'error', text: message })
        })
    },
    [authoring, canWrite, currentTask, projectId, setNotice, storage, workspaceId],
  )
}

export function useReferenceRoleActions(storage: ReferenceStorage, options: RoleActionOptions) {
  const task = options.currentTask
  // 服务端还会核对未决生成记录与账本。切换任务或刷新参考列表期间，任务本身的锁仍生效。
  const locked =
    task !== null &&
    ((storage.state?.taskId === task.id && storage.state.locked) ||
      task.tour.locked ||
      task.spent > 0 ||
      task.tour.frozen_segments.length > 0 ||
      task.segments.some((segment) => Boolean(segment.file)))
  const writeOptions = { ...options, canWrite: options.canWrite && !locked }
  const runRoleMutation = useRoleMutation(storage, writeOptions)
  const upload = useUploadAction(writeOptions, runRoleMutation)
  const { attach, remove } = useAttachRemoveActions(writeOptions, runRoleMutation)
  const preview = usePreviewAction(storage, options)
  return { locked, upload, attach, remove, preview }
}
