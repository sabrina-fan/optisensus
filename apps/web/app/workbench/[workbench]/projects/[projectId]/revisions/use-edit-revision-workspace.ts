'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  EditRevisionApiError,
  applyRevisionPatch,
  createRevisionAnnotation,
  fetchRevisionWorkspace,
  generateRevisionPatch,
  rejectRevisionPatch,
  removeRevisionAttachment,
  revisionErrorText,
  undoRevision,
  type CreateAnnotationRequest,
} from '../../../../../../lib/edit-revision-client.ts'
import type { RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'

type Runner = (
  label: string,
  action: () => Promise<RevisionWorkspaceData>,
  successText: string,
  fallbackText: string,
) => Promise<boolean>

type PatchGenerateInput = {
  templateId: string
  templateVersion: number
  profileKey: string
  prompt: string
  annotationIds: string[]
  replacementAsset: { assetId: string; versionId: string } | null
}

function useRevisionRunner(
  setData: (next: RevisionWorkspaceData) => void,
  setBusy: (next: string | null) => void,
  setError: (next: string) => void,
  setNotice: (next: string) => void,
  setConflictPrompt: (next: boolean) => void,
): Runner {
  return useCallback<Runner>(
    async (label, action, successText, fallbackText) => {
      setBusy(label)
      setError('')
      setNotice('')
      try {
        setData(await action())
        if (label === 'annotation') setConflictPrompt(false)
        setNotice(successText)
        return true
      } catch (cause) {
        if (cause instanceof EditRevisionApiError && cause.code === 'EDIT_REVISION_VERSION_CONFLICT') {
          setConflictPrompt(true)
        }
        setError(revisionErrorText(cause, fallbackText))
        return false
      } finally {
        setBusy(null)
      }
    },
    [setBusy, setConflictPrompt, setData, setError, setNotice],
  )
}

function useGeneratePatch(base: string, data: RevisionWorkspaceData | null, run: Runner) {
  const pending = useRef<{ signature: string; key: string } | null>(null)
  return useCallback(
    (input: PatchGenerateInput): Promise<boolean> => {
      if (!data) return Promise.resolve(false)
      const request = {
        ...input,
        expectedRevision: data.currentRevision.revision,
        expectedFlowVersion: data.edit.version,
      }
      const selected = data.annotations.filter((item) => input.annotationIds.includes(item.id))
      const signature = JSON.stringify([base, request, selected.map((item) => item.updatedAt)])
      if (pending.current?.signature !== signature) {
        pending.current = { signature, key: `cy007-patch-${crypto.randomUUID()}` }
      }
      const attempt = pending.current
      return run(
        'generate',
        async () => {
          try {
            const workspace = await generateRevisionPatch(base, { ...request, idempotencyKey: attempt.key })
            if (pending.current === attempt) pending.current = null
            return workspace
          } catch (error) {
            // 网络中断或状态未知时沿用原键，明确拒绝或终态失败后才允许新一轮。
            if (
              error instanceof EditRevisionApiError &&
              ((error.status >= 400 && error.status < 500) || error.code === 'EDIT_REVISION_MODEL_FAILED') &&
              pending.current === attempt
            )
              pending.current = null
            throw error
          }
        },
        '已生成结构化配方补丁预览，审批后应用',
        '生成补丁失败',
      )
    },
    [base, data, run],
  )
}

function usePatchActions(base: string, data: RevisionWorkspaceData | null, run: Runner) {
  const generatePatch = useGeneratePatch(base, data, run)
  const applyPatch = useCallback(
    (patchId: string, note: string): Promise<boolean> => {
      if (!data) return Promise.resolve(false)
      return run(
        'apply',
        () =>
          applyRevisionPatch(base, patchId, {
            expectedRevision: data.currentRevision.revision,
            expectedFlowVersion: data.edit.version,
            ...(note.trim() ? { note: note.trim() } : {}),
          }),
        '已审批应用补丁，生成新修订并使 CY-006 旧确认失效',
        '应用补丁失败',
      )
    },
    [base, data, run],
  )

  const rejectPatch = useCallback(
    (patchId: string, reason: string) =>
      run('reject', () => rejectRevisionPatch(base, patchId, reason), '已驳回该补丁预览', '驳回补丁失败'),
    [base, run],
  )

  const undo = useCallback(
    (reason: string): Promise<boolean> => {
      if (!data) return Promise.resolve(false)
      return run(
        'undo',
        () =>
          undoRevision(base, {
            expectedRevision: data.currentRevision.revision,
            expectedFlowVersion: data.edit.version,
            reason,
          }),
        '已撤销并生成恢复修订，旧成片、旧素材与审批历史仍可追溯',
        '撤销修订失败',
      )
    },
    [base, data, run],
  )

  return { generatePatch, applyPatch, rejectPatch, undo }
}

export function useEditRevisionWorkspace(base: string) {
  const [data, setData] = useState<RevisionWorkspaceData | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [conflictPrompt, setConflictPrompt] = useState(false)

  useEffect(() => {
    setLoading(true)
    setError('')
    void fetchRevisionWorkspace(base)
      .then(setData)
      .catch((cause) => setError(revisionErrorText(cause, '加载工作区失败')))
      .finally(() => setLoading(false))
  }, [base])

  const run = useRevisionRunner(setData, setBusy, setError, setNotice, setConflictPrompt)
  const saveAnnotation = useCallback(
    (input: CreateAnnotationRequest) =>
      run(
        'annotation',
        () => createRevisionAnnotation(base, input),
        '已保存批注并绑定时间码、附件序号与目标修订',
        '保存批注失败',
      ),
    [base, run],
  )
  const removeAttachment = useCallback(
    (annotationId: string, attachmentId: string) =>
      run(
        'remove',
        () => removeRevisionAttachment(base, annotationId, attachmentId),
        '已移除附件并同步清理标记',
        '移除附件失败',
      ),
    [base, run],
  )
  const patchActions = usePatchActions(base, data, run)

  return {
    data,
    loading,
    busy,
    error,
    notice,
    conflictPrompt,
    setError,
    setNotice,
    setConflictPrompt,
    saveAnnotation,
    removeAttachment,
    ...patchActions,
  }
}
