'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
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
  type GeneratePatchRequest,
} from '../../../../../../lib/edit-revision-client.ts'
import { currentCyActor } from '../../../../../../lib/cy-attempt.ts'
import { submitRevisionDraft } from '../../../../../../lib/edit-revision-retry.ts'
import type { RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'
import {
  useEditRevisionRequestControl,
  type EditRevisionRequestControl,
} from './edit-revision-request-control.ts'

type Runner = (
  label: string,
  action: () => Promise<RevisionWorkspaceData | { workspace: RevisionWorkspaceData; notice: string }>,
  successText: string,
  fallbackText: string,
) => Promise<boolean>

type RevisionRunnerSetters = {
  readonly setData: (next: RevisionWorkspaceData) => void
  readonly setBusy: (next: string | null) => void
  readonly setError: (next: string) => void
  readonly setNotice: (next: string) => void
  readonly setConflictPrompt: (next: boolean) => void
}

export type PatchGenerateInput = Omit<
  GeneratePatchRequest,
  'inputVersion' | 'expectedRevision' | 'expectedFlowVersion' | 'idempotencyKey' | 'parameters'
>

function applyRunnerResult(
  result: RevisionWorkspaceData | { workspace: RevisionWorkspaceData; notice: string },
  label: string,
  successText: string,
  setters: RevisionRunnerSetters,
): void {
  setters.setData('workspace' in result ? result.workspace : result)
  if (label === 'annotation') setters.setConflictPrompt(false)
  setters.setNotice('notice' in result ? result.notice : successText)
}

function markRevisionConflict(cause: unknown, setters: RevisionRunnerSetters): void {
  if (cause instanceof EditRevisionApiError && cause.code === 'EDIT_REVISION_VERSION_CONFLICT') {
    setters.setConflictPrompt(true)
  }
}

function useRevisionRunner(control: EditRevisionRequestControl, setters: RevisionRunnerSetters): Runner {
  return useCallback<Runner>(
    async (label, action, successText, fallbackText) => {
      const lease = control.begin()
      if (!lease) return false
      setters.setBusy(label)
      setters.setError('')
      setters.setNotice('')
      try {
        const result = await action()
        if (!control.isCurrent(lease)) return false
        applyRunnerResult(result, label, successText, setters)
        return true
      } catch (cause) {
        if (!control.isCurrent(lease)) return false
        markRevisionConflict(cause, setters)
        setters.setError(revisionErrorText(cause, fallbackText))
        return false
      } finally {
        if (control.isCurrent(lease)) {
          setters.setBusy(null)
          control.finish(lease)
        }
      }
    },
    [control, setters],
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
        '预览已生成。请核对改动，再确认应用或驳回。',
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
        '改片已应用。新版本需要重新审批，旧确认已失效。',
        '应用补丁失败',
      )
    },
    [base, data, run],
  )

  const rejectPatch = useCallback(
    (patchId: string, reason: string) =>
      run('reject', () => rejectRevisionPatch(base, patchId, reason), '已驳回此改片方案', '驳回补丁失败'),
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

function useRevisionWorkspaceLoader(
  base: string,
  control: EditRevisionRequestControl,
  setters: {
    readonly setData: (next: RevisionWorkspaceData) => void
    readonly setActor: (next: string) => void
    readonly setLoading: (next: boolean) => void
    readonly setError: (next: string) => void
  },
) {
  const { setData, setActor, setLoading, setError } = setters
  useEffect(() => {
    const token = control.nextSequence()
    setLoading(true)
    setError('')
    void Promise.all([currentCyActor(), fetchRevisionWorkspace(base)])
      .then(([user, workspace]) => {
        if (!control.isLatestSequence(token)) return
        setActor(user)
        setData(workspace)
      })
      .catch((cause) => {
        if (control.isLatestSequence(token)) {
          setError(revisionErrorText(cause, '加载工作区失败'))
        }
      })
      .finally(() => {
        if (control.isLatestSequence(token)) setLoading(false)
      })
  }, [base, control, setActor, setData, setError, setLoading])
}

export function useEditRevisionWorkspace(base: string) {
  const [data, setData] = useState<RevisionWorkspaceData | null>(null)
  const [actor, setActor] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [conflictPrompt, setConflictPrompt] = useState(false)
  const control = useEditRevisionRequestControl(base)
  const setters = useMemo(
    () => ({ setData, setBusy, setError, setNotice, setConflictPrompt }),
    [setBusy, setConflictPrompt, setData, setError, setNotice],
  )
  useRevisionWorkspaceLoader(base, control, { setData, setActor, setLoading, setError })
  const run = useRevisionRunner(control, setters)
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
