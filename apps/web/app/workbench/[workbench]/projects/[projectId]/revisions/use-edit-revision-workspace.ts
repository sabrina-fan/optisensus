'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  EditRevisionApiError,
  applyRevisionPatch,
  createRevisionAnnotation,
  fetchRevisionWorkspace,
  rejectRevisionPatch,
  removeRevisionAttachment,
  revisionErrorText,
  undoRevision,
  type CreateAnnotationRequest,
} from '../../../../../../lib/edit-revision-client.ts'
import { currentCyActor } from '../../../../../../lib/cy-attempt.ts'
import { submitRevisionDraft } from '../../../../../../lib/edit-revision-retry.ts'
import type { RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'

type Runner = (
  label: string,
  action: () => Promise<RevisionWorkspaceData | { workspace: RevisionWorkspaceData; notice: string }>,
  successText: string,
  fallbackText: string,
) => Promise<boolean>

type PatchGenerateInput = {
  templateId: string
  templateVersion: number
  profileKey: string
  prompt: string
  includeCurrentFrames?: true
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
        const result = await action()
        setData('workspace' in result ? result.workspace : result)
        if (label === 'annotation') setConflictPrompt(false)
        setNotice('notice' in result ? result.notice : successText)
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

function useGeneratePatch(base: string, data: RevisionWorkspaceData | null, run: Runner, actor: string) {
  return useCallback(
    (input: PatchGenerateInput): Promise<boolean> => {
      if (!data) return Promise.resolve(false)
      const request = {
        ...input,
        expectedRevision: data.currentRevision.revision,
        expectedFlowVersion: data.edit.version,
      }
      return run(
        'generate',
        () => submitRevisionDraft(actor, base, request, data),
        '已生成结构化配方补丁预览，审批后应用',
        '生成补丁失败',
      )
    },
    [actor, base, data, run],
  )
}

function usePatchActions(base: string, data: RevisionWorkspaceData | null, run: Runner, actor: string) {
  const generatePatch = useGeneratePatch(base, data, run, actor)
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
  const [actor, setActor] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [conflictPrompt, setConflictPrompt] = useState(false)

  useEffect(() => {
    setLoading(true)
    setError('')
    void Promise.all([currentCyActor(), fetchRevisionWorkspace(base)])
      .then(([user, workspace]) => {
        setActor(user)
        setData(workspace)
      })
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
  const patchActions = usePatchActions(base, data, run, actor)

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
