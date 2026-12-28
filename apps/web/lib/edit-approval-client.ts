import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import {
  parseEditApprovalDetailPayload,
  parseEditApprovalFlowListPayload,
  parseEditApprovalOptionsPayload,
  parseEditApprovalResumeSummary,
} from './edit-approval-parsers.ts'
import type {
  ApproveScreenshotsInput,
  CreateEditFlowInput,
  EditApprovalDetail,
  EditOriginalInput,
  EditApprovalOptions,
  EditApprovalSummary,
  EditResumeSummary,
  PauseEditApprovalInput,
  RejectEditStageInput,
  ResumeEditApprovalInput,
  ResumeEditApprovalOutcome,
  ReviseEditFlowInput,
  RevokeEditApprovalInput,
} from './edit-approval-types.ts'

export function editApprovalBasePath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/edits`
}

export class EditApprovalApiError extends Error {
  override readonly name = 'EditApprovalApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

function jsonInit(method: 'POST', body: unknown): RequestInit {
  return {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

async function requestObject(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'EDIT_APPROVAL_REQUEST_FAILED'
    throw new EditApprovalApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new EditApprovalApiError('EDIT_APPROVAL_RESPONSE_INVALID', fallback, response.status)
  return payload
}

async function parseOrThrow<T>(
  load: Promise<JsonRecord>,
  parse: (payload: unknown) => T | undefined,
  fallback: string,
): Promise<T> {
  const payload = await load
  const parsed = parse(payload)
  if (parsed === undefined) {
    throw new EditApprovalApiError('EDIT_APPROVAL_RESPONSE_INVALID', fallback, 200)
  }
  return parsed
}

function detailOf(
  base: string,
  editId: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<EditApprovalDetail> {
  return parseOrThrow(
    requestObject(`${base}/${encodeURIComponent(editId)}`, init, fallback),
    parseEditApprovalDetailPayload,
    '审批流程响应异常',
  )
}

function actionOf(
  base: string,
  editId: string,
  suffix: string,
  body: unknown,
  fallback: string,
): Promise<EditApprovalDetail> {
  return parseOrThrow(
    requestObject(`${base}/${encodeURIComponent(editId)}/${suffix}`, jsonInit('POST', body), fallback),
    parseEditApprovalDetailPayload,
    '审批流程响应异常',
  )
}

export function fetchEditApprovalOptions(base: string): Promise<EditApprovalOptions> {
  return parseOrThrow(
    requestObject(`${base}/options`, undefined, '审批选项加载失败'),
    parseEditApprovalOptionsPayload,
    '审批选项响应异常',
  )
}

export function fetchEditApprovalFlows(base: string): Promise<EditApprovalSummary[]> {
  return parseOrThrow(
    requestObject(base, undefined, '审批流程列表加载失败'),
    parseEditApprovalFlowListPayload,
    '审批流程列表响应异常',
  )
}

export function fetchEditApprovalDetail(base: string, editId: string): Promise<EditApprovalDetail> {
  return detailOf(base, editId, undefined, '审批流程详情加载失败')
}

function matchesSegment(
  bound: NonNullable<EditApprovalDetail['binding']['original']>,
  input: EditOriginalInput,
) {
  const { sampleRange, timeline } = bound
  if (!input.range) return sampleRange.startFrame === 0 && sampleRange.endFrame === timeline.frames
  return (
    Math.abs(sampleRange.startFrame - input.range.startSeconds * timeline.fps) <= 1e-6 &&
    Math.abs(sampleRange.endFrame - input.range.endSeconds * timeline.fps) <= 1e-6
  )
}

function checkSource(detail: EditApprovalDetail, input: EditOriginalInput | undefined) {
  if (!input) return detail
  const bound = detail.binding.original
  if (
    !bound ||
    bound.version !== input.version ||
    bound.assetId !== input.assetId ||
    bound.versionId !== input.versionId ||
    (input.version === 2 && (bound.editorRevision !== input.editorRevision || !matchesSegment(bound, input)))
  ) {
    throw new EditApprovalApiError(
      'EDIT_EDITOR_REVISION_MISMATCH',
      '审批回执与所选片源不一致，请刷新核对。',
      200,
    )
  }
  return detail
}

export async function createEditApprovalFlow(
  base: string,
  input: CreateEditFlowInput,
): Promise<EditApprovalDetail> {
  const detail = await parseOrThrow(
    requestObject(base, jsonInit('POST', input), '审批流程创建失败'),
    parseEditApprovalDetailPayload,
    '审批流程响应异常',
  )
  return checkSource(detail, input.original)
}

export function approveEditScreenshots(
  base: string,
  editId: string,
  input: ApproveScreenshotsInput,
): Promise<EditApprovalDetail> {
  const body = {
    stage: 'screenshots',
    version: input.version,
    ...(input.slot === undefined ? {} : { slot: input.slot }),
    ...(input.frameIndices === undefined ? {} : { frameIndices: input.frameIndices }),
  }
  return parseOrThrow(
    requestObject(`${base}/${encodeURIComponent(editId)}/approvals`, jsonInit('POST', body), '截图确认失败'),
    parseEditApprovalDetailPayload,
    '审批流程响应异常',
  )
}

export function approveEditSample(
  base: string,
  editId: string,
  version: number,
): Promise<EditApprovalDetail> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(editId)}/approvals`,
      jsonInit('POST', { stage: 'sample', version }),
      '样片确认失败',
    ),
    parseEditApprovalDetailPayload,
    '审批流程响应异常',
  )
}

export function rejectEditStage(
  base: string,
  editId: string,
  input: RejectEditStageInput,
): Promise<EditApprovalDetail> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(editId)}/approvals`,
      jsonInit('POST', { ...input, decision: 'reject' }),
      '退回失败',
    ),
    parseEditApprovalDetailPayload,
    '审批流程响应异常',
  )
}

export function rechooseEditCandidates(
  base: string,
  editId: string,
  version: number,
): Promise<EditApprovalDetail> {
  return actionOf(base, editId, 'rechoose', { version }, '更换候选失败')
}

export function revokeEditApproval(
  base: string,
  editId: string,
  input: RevokeEditApprovalInput,
): Promise<EditApprovalDetail> {
  return actionOf(base, editId, 'revoke', input, '撤销确认失败')
}

export async function reviseEditFlow(
  base: string,
  editId: string,
  input: ReviseEditFlowInput,
): Promise<EditApprovalDetail> {
  const body = {
    version: input.version,
    ...(input.original ? { original: input.original } : {}),
    ...(input.animationSnapshotId === undefined ? {} : { animationSnapshotId: input.animationSnapshotId }),
    ...(input.proposalId === undefined ? {} : { proposalId: input.proposalId }),
  }
  const detail = await actionOf(base, editId, 'revise', body, '更换版本失败')
  if (
    input.original &&
    (detail.editId !== editId ||
      detail.version <= input.version ||
      detail.stage !== 'screenshots' ||
      detail.sample ||
      detail.final)
  ) {
    throw new EditApprovalApiError(
      'EDIT_APPROVAL_RESPONSE_INVALID',
      '换版回执异常，请刷新核对审批阶段。',
      200,
    )
  }
  return checkSource(detail, input.original)
}

export function pauseEditApproval(
  base: string,
  editId: string,
  input: PauseEditApprovalInput,
): Promise<EditApprovalDetail> {
  const body = {
    version: input.version,
    targetStage: input.targetStage,
    ...(input.slot === undefined ? {} : { slot: input.slot }),
    ...(input.frameIndices === undefined ? {} : { frameIndices: input.frameIndices }),
  }
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(editId)}/pause`,
      jsonInit('POST', body),
      '保存暂停检查点失败',
    ),
    parseEditApprovalDetailPayload,
    '审批流程响应异常',
  )
}

export async function resumeEditApproval(
  base: string,
  editId: string,
  input: ResumeEditApprovalInput,
): Promise<ResumeEditApprovalOutcome & { resume: EditResumeSummary }> {
  const body = {
    version: input.version,
    ...(input.checkpointId === undefined ? {} : { checkpointId: input.checkpointId }),
  }
  const payload = await requestObject(
    `${base}/${encodeURIComponent(editId)}/resume`,
    jsonInit('POST', body),
    '继续执行失败',
  )
  const detail = parseEditApprovalDetailPayload(payload)
  const resume = parseEditApprovalResumeSummary(payload.resume)
  if (!detail || !resume) {
    throw new EditApprovalApiError('EDIT_APPROVAL_RESPONSE_INVALID', '审批流程响应异常', 200)
  }
  return { detail, resume }
}

export function editApprovalErrorText(cause: unknown, fallback: string): string {
  if (cause instanceof EditApprovalApiError) return `${cause.message}（${cause.code}）`
  if (cause instanceof Error && cause.message.length > 0) return cause.message
  return fallback
}

export async function removeEditTask(base: string, flow: EditApprovalSummary) {
  const result = await requestObject(
    `${base}/${encodeURIComponent(flow.editId)}/remove`,
    jsonInit('POST', { confirmed: true, version: flow.version }),
    '任务移除失败，请刷新后再试。',
  )
  if (result.status !== 'ok') throw new Error('无法确认移除结果，请刷新列表。')
}
