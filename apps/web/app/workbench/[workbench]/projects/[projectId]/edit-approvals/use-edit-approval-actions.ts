'use client'

import { useRef } from 'react'
import {
  approveEditSample,
  approveEditScreenshots,
  createEditApprovalFlow,
  editApprovalErrorText,
  pauseEditApproval,
  rechooseEditCandidates,
  rejectEditStage,
  resumeEditApproval,
  reviseEditFlow,
  revokeEditApproval,
} from '../../../../../../lib/edit-approval-client.ts'
import {
  checkpointSummaryText,
  editStageLabel,
  editStageNameLabel,
  resumeSummaryText,
  verificationLabel,
} from '../../../../../../lib/edit-approval-model.ts'
import type {
  CreateEditFlowInput,
  EditRevisionChoice,
  EditApprovalDetail,
  EditApprovalStageName,
  EditLayoutSlot,
  PauseEditApprovalInput,
} from '../../../../../../lib/edit-approval-types.ts'
import type { EditApprovalRequestControl } from './edit-approval-request-control.ts'
import type { EditApprovalDocuments } from './use-edit-approval-documents.ts'

type DetailTask = {
  changesSource?: boolean
  busy: string
  fallback: string
  run: () => Promise<EditApprovalDetail>
  notice: (detail: EditApprovalDetail) => string
}

type ScreenshotChoice = { slot?: EditLayoutSlot; frameIndices?: number[] }
type ExecuteTask = (task: DetailTask, target: EditApprovalDetail | null) => Promise<void>

type BoundSource = Extract<EditApprovalDetail['binding']['original'], { version: 2 }>

function sameRevision(prior: BoundSource, current: BoundSource) {
  return (
    prior.assetId === current.assetId &&
    prior.versionId === current.versionId &&
    prior.editorRevision === current.editorRevision &&
    prior.editorDigest === current.editorDigest &&
    prior.subtitleDigest === current.subtitleDigest &&
    prior.sampleRange.startFrame === current.sampleRange.startFrame &&
    prior.sampleRange.endFrame === current.sampleRange.endFrame
  )
}

function verifyContinuity(previous: EditApprovalDetail | null, next: EditApprovalDetail) {
  const prior = previous?.binding.original
  if (prior?.editorRevision === undefined) return
  const current = next.binding.original
  if (
    next.editId !== previous?.editId ||
    current?.editorRevision === undefined ||
    !sameRevision(prior, current)
  )
    throw new Error('审批回执的工程修订或代表段已变更，请刷新核对。')
}

function detailOrError(docs: EditApprovalDocuments): EditApprovalDetail | null {
  if (docs.detail) return docs.detail
  docs.setError('请先选择或创建审批流程。')
  return null
}

function currentStage(detail: EditApprovalDetail): EditApprovalStageName | null {
  if (detail.stage === 'screenshots') return 'screenshots'
  if (detail.stage === 'sample') return 'sample'
  return null
}

function screenshotNotice(next: EditApprovalDetail): string {
  if (!next.sample) return '已确认截图并生成样片。'
  return `已确认截图并生成样片，${verificationLabel(next.sample.verification)}。`
}

function revisionInput(detail: EditApprovalDetail, choice: EditRevisionChoice) {
  return {
    version: detail.version,
    ...(choice.original ? { original: choice.original } : {}),
    ...(choice.snapshotId && (!choice.original || choice.snapshotId !== detail.animationSnapshotId)
      ? { animationSnapshotId: choice.snapshotId }
      : {}),
    ...(choice.proposalId && (!choice.original || choice.proposalId !== detail.proposalId)
      ? { proposalId: choice.proposalId }
      : {}),
  }
}

function applyTaskDetail(
  docs: EditApprovalDocuments,
  task: DetailTask,
  target: EditApprovalDetail | null,
  detail: EditApprovalDetail,
): void {
  if (!task.changesSource) verifyContinuity(target ?? docs.detail, detail)
  docs.applyDetail(detail)
  docs.setNotice(task.notice(detail))
}

function useEditApprovalCreateActions(base: string, docs: EditApprovalDocuments, run: ExecuteTask) {
  const create = (input: CreateEditFlowInput): Promise<void> =>
    run(
      {
        busy: 'create',
        changesSource: true,
        fallback: '创建审批流程失败',
        run: () => createEditApprovalFlow(base, input),
        notice: (detail) => `已创建审批流程「${detail.title}」，当前${editStageLabel(detail.stage)}。`,
      },
      null,
    )

  const confirmScreenshots = (choice: ScreenshotChoice): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    return run(
      {
        busy: 'screenshots',
        fallback: '确认截图失败',
        run: () => approveEditScreenshots(base, detail.editId, { version: detail.version, ...choice }),
        notice: screenshotNotice,
      },
      detail,
    )
  }

  const pause = (choice: Omit<PauseEditApprovalInput, 'version'>): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    return run(
      {
        busy: 'pause',
        fallback: '暂停失败',
        run: () => pauseEditApproval(base, detail.editId, { version: detail.version, ...choice }),
        notice: (next) => `已保存暂停检查点：${checkpointSummaryText(next)}`,
      },
      detail,
    )
  }

  return { create, confirmScreenshots, pause }
}

function useEditApprovalResumeAction(
  base: string,
  docs: EditApprovalDocuments,
  control: EditApprovalRequestControl,
  isTargetCurrent: (target: EditApprovalDetail) => boolean,
) {
  return async (): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return
    const lease = control.beginMutation('resume')
    if (!lease) return
    const targetStillCurrent = (): boolean => isTargetCurrent(detail)
    const canWriteBack = (): boolean => control.isCurrent(lease) && targetStillCurrent()
    docs.setBusy('resume')
    docs.setError(null)
    docs.setNotice(null)
    docs.setResume(null)
    try {
      const checkpointId = detail.checkpoint?.status === 'active' ? detail.checkpoint.checkpointId : undefined
      const outcome = await resumeEditApproval(base, detail.editId, {
        version: detail.version,
        ...(checkpointId === undefined ? {} : { checkpointId }),
      })
      if (!canWriteBack()) return
      verifyContinuity(detail, outcome.detail)
      docs.applyDetail(outcome.detail)
      docs.setResume(outcome.resume)
      docs.setNotice(
        resumeSummaryText(
          outcome.resume.targetStage,
          outcome.resume.performedSteps,
          outcome.resume.idempotent,
        ),
      )
    } catch (cause) {
      if (canWriteBack()) {
        docs.setError(editApprovalErrorText(cause, '继续执行失败'))
      }
    } finally {
      if (control.isCurrent(lease)) {
        docs.setBusy(null)
        control.finishMutation(lease)
      }
    }
  }
}

function useEditApprovalSampleActions(base: string, docs: EditApprovalDocuments, run: ExecuteTask) {
  const confirmSample = (): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    return run(
      {
        busy: 'sample',
        fallback: '确认样片失败',
        run: () => approveEditSample(base, detail.editId, detail.version),
        notice: (next) =>
          next.final
            ? `已确认样片并生成成片，${verificationLabel(next.final.verification)}。`
            : '已确认样片并生成成片。',
      },
      detail,
    )
  }

  const reject = (reason: string): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    const stage = currentStage(detail)
    if (!stage) {
      docs.setError('成片已生成，不能退回当前阶段。')
      return Promise.resolve()
    }
    return run(
      {
        busy: 'reject',
        fallback: '退回失败',
        run: () => rejectEditStage(base, detail.editId, { stage, version: detail.version, reason }),
        notice: () => `已退回${editStageNameLabel(stage)}确认，旧确认已失效。`,
      },
      detail,
    )
  }

  const revise = (choice: EditRevisionChoice): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    return run(
      {
        busy: 'revise',
        changesSource: Boolean(choice.original),
        fallback: '更换版本失败',
        run: () => reviseEditFlow(base, detail.editId, revisionInput(detail, choice)),
        notice: () => '已更换版本，旧确认已失效，请重新确认截图。',
      },
      detail,
    )
  }

  return { confirmSample, reject, revise }
}

function useEditApprovalFlowActions(base: string, docs: EditApprovalDocuments, run: ExecuteTask) {
  const rechoose = (): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    return run(
      {
        busy: 'rechoose',
        fallback: '更换候选失败',
        run: () => rechooseEditCandidates(base, detail.editId, detail.version),
        notice: (next) => `已换到第 ${next.layoutRound + 1} 轮候选。`,
      },
      detail,
    )
  }

  const revoke = (reason: string): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    return run(
      {
        busy: 'revoke',
        fallback: '撤销确认失败',
        run: () => revokeEditApproval(base, detail.editId, { version: detail.version, reason }),
        notice: () => '已撤销当前确认，旧确认全部失效。',
      },
      detail,
    )
  }

  return { rechoose, revoke }
}

export function useEditApprovalActions(
  base: string,
  docs: EditApprovalDocuments,
  control: EditApprovalRequestControl,
) {
  const selectedIdRef = useRef(docs.selectedId)
  selectedIdRef.current = docs.selectedId
  const detailRef = useRef(docs.detail)
  detailRef.current = docs.detail

  const targetStillCurrent = (target: EditApprovalDetail | null): boolean =>
    target === null ||
    (selectedIdRef.current === target.editId && detailRef.current?.version === target.version)

  const run: ExecuteTask = async (task, target) => {
    const lease = control.beginMutation(task.busy)
    if (!lease) return
    const currentTarget = (): boolean => targetStillCurrent(target)
    docs.setBusy(task.busy)
    docs.setError(null)
    docs.setNotice(null)
    docs.setResume(null)
    try {
      const detail = await task.run()
      if (!control.isCurrent(lease) || (target !== null && !currentTarget())) return
      applyTaskDetail(docs, task, target, detail)
    } catch (cause) {
      if (control.isCurrent(lease) && currentTarget()) {
        docs.setError(editApprovalErrorText(cause, task.fallback))
      }
    } finally {
      if (control.isCurrent(lease)) {
        docs.setBusy(null)
        control.finishMutation(lease)
      }
    }
  }

  const creation = useEditApprovalCreateActions(base, docs, run)
  const resumeFlow = useEditApprovalResumeAction(base, docs, control, targetStillCurrent)
  const sample = useEditApprovalSampleActions(base, docs, run)
  const flow = useEditApprovalFlowActions(base, docs, run)
  return { ...creation, resumeFlow, ...sample, ...flow }
}
