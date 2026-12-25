'use client'

import {
  approveEditSample,
  approveEditScreenshots,
  createEditApprovalFlow,
  editApprovalErrorText,
  rechooseEditCandidates,
  rejectEditStage,
  reviseEditFlow,
  revokeEditApproval,
} from '../../../../../../lib/edit-approval-client.ts'
import {
  editStageLabel,
  editStageNameLabel,
  verificationLabel,
} from '../../../../../../lib/edit-approval-model.ts'
import type {
  CreateEditFlowInput,
  EditApprovalDetail,
  EditApprovalStageName,
  EditLayoutSlot,
} from '../../../../../../lib/edit-approval-types.ts'
import type { EditApprovalDocuments } from './use-edit-approval-documents.ts'

type DetailTask = {
  busy: string
  fallback: string
  run: () => Promise<EditApprovalDetail>
  notice: (detail: EditApprovalDetail) => string
}

type ScreenshotChoice = { slot?: EditLayoutSlot; frameIndices?: number[] }
type ReviseChoice = { snapshotId: string; proposalId: string }

async function executeTask(docs: EditApprovalDocuments, task: DetailTask): Promise<void> {
  docs.setBusy(task.busy)
  docs.setError(null)
  docs.setNotice(null)
  try {
    const detail = await task.run()
    docs.applyDetail(detail)
    docs.setNotice(task.notice(detail))
  } catch (cause) {
    docs.setError(editApprovalErrorText(cause, task.fallback))
  } finally {
    docs.setBusy(null)
  }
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

function useEditApprovalCreateActions(base: string, docs: EditApprovalDocuments) {
  const create = (input: CreateEditFlowInput): Promise<void> =>
    executeTask(docs, {
      busy: 'create',
      fallback: '创建审批流程失败',
      run: () => createEditApprovalFlow(base, input),
      notice: (detail) => `已创建审批流程「${detail.title}」，当前${editStageLabel(detail.stage)}。`,
    })

  const confirmScreenshots = (choice: ScreenshotChoice): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    return executeTask(docs, {
      busy: 'screenshots',
      fallback: '确认截图失败',
      run: () => approveEditScreenshots(base, detail.editId, { version: detail.version, ...choice }),
      notice: screenshotNotice,
    })
  }

  return { create, confirmScreenshots }
}

function useEditApprovalSampleActions(base: string, docs: EditApprovalDocuments) {
  const confirmSample = (): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    return executeTask(docs, {
      busy: 'sample',
      fallback: '确认样片失败',
      run: () => approveEditSample(base, detail.editId, detail.version),
      notice: (next) =>
        next.final
          ? `已确认样片并生成成片，${verificationLabel(next.final.verification)}。`
          : '已确认样片并生成成片。',
    })
  }

  const reject = (reason: string): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    const stage = currentStage(detail)
    if (!stage) {
      docs.setError('成片已生成，不能退回当前阶段。')
      return Promise.resolve()
    }
    return executeTask(docs, {
      busy: 'reject',
      fallback: '退回失败',
      run: () => rejectEditStage(base, detail.editId, { stage, version: detail.version, reason }),
      notice: () => `已退回${editStageNameLabel(stage)}确认，旧确认已失效。`,
    })
  }

  const revise = (choice: ReviseChoice): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    const input = {
      version: detail.version,
      ...(choice.snapshotId ? { animationSnapshotId: choice.snapshotId } : {}),
      ...(choice.proposalId ? { proposalId: choice.proposalId } : {}),
    }
    return executeTask(docs, {
      busy: 'revise',
      fallback: '更换版本失败',
      run: () => reviseEditFlow(base, detail.editId, input),
      notice: () => '已更换版本，旧确认已失效，请重新确认截图。',
    })
  }

  return { confirmSample, reject, revise }
}

function useEditApprovalFlowActions(base: string, docs: EditApprovalDocuments) {
  const rechoose = (): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    return executeTask(docs, {
      busy: 'rechoose',
      fallback: '更换候选失败',
      run: () => rechooseEditCandidates(base, detail.editId, detail.version),
      notice: (next) => `已换到第 ${next.layoutRound + 1} 轮候选。`,
    })
  }

  const revoke = (reason: string): Promise<void> => {
    const detail = detailOrError(docs)
    if (!detail) return Promise.resolve()
    return executeTask(docs, {
      busy: 'revoke',
      fallback: '撤销确认失败',
      run: () => revokeEditApproval(base, detail.editId, { version: detail.version, reason }),
      notice: () => '已撤销当前确认，旧确认全部失效。',
    })
  }

  return { rechoose, revoke }
}

export function useEditApprovalActions(base: string, docs: EditApprovalDocuments) {
  const creation = useEditApprovalCreateActions(base, docs)
  const sample = useEditApprovalSampleActions(base, docs)
  const flow = useEditApprovalFlowActions(base, docs)
  return { ...creation, ...sample, ...flow }
}
