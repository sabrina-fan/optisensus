import { requestNarration, narrationProjectPath } from './narration-client.ts'
import { parseReadGrantEnvelope } from './narration-prompt-parse.ts'
import { parseTaskEnvelope } from './narration-parse.ts'
import {
  parseReferenceMutationEnvelope,
  parseReferenceReconfirmEnvelope,
  parseReferenceStateEnvelope,
  parseReferenceUploadEnvelope,
  parseWardrobeExtractionEnvelope,
} from './jm-reference-parse.ts'
import type {
  ReferenceCrop,
  ReferenceMutationResult,
  ReferenceReconfirmResult,
  ReferenceRole,
  ReferenceState,
  ReferenceTrim,
  ReferenceUploadTicket,
  WardrobeExtractionResult,
} from './jm-reference-types.ts'
import type { JmReadGrant, JmTask } from './narration-types.ts'

function taskReferencesPath(workspaceId: string, projectId: string, taskId: string): string {
  return `${narrationProjectPath(workspaceId, projectId)}/tasks/${encodeURIComponent(taskId)}/references`
}

function taskWardrobePath(workspaceId: string, projectId: string, taskId: string): string {
  return `${narrationProjectPath(workspaceId, projectId)}/tasks/${encodeURIComponent(taskId)}/wardrobe`
}

function taskAppearanceCopyPath(workspaceId: string, projectId: string, taskId: string): string {
  return `${narrationProjectPath(workspaceId, projectId)}/tasks/${encodeURIComponent(taskId)}/copy-appearance`
}

export function fetchReferenceState(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<ReferenceState> {
  return requestNarration(
    taskReferencesPath(workspaceId, projectId, taskId),
    'GET',
    undefined,
    parseReferenceStateEnvelope,
    '参考素材状态响应异常',
  )
}

export function createReferenceUpload(
  workspaceId: string,
  projectId: string,
  taskId: string,
  role: ReferenceRole,
  input: { fileName: string; contentType: string; byteSize: number },
): Promise<ReferenceUploadTicket> {
  return requestNarration(
    `${taskReferencesPath(workspaceId, projectId, taskId)}/${role}/uploads`,
    'POST',
    input,
    parseReferenceUploadEnvelope,
    '创建参考素材上传会话响应异常',
  )
}

type CompleteReferenceUploadInput = {
  expectedVersion: number
  sha256: string
  crop: ReferenceCrop | null
  trim: ReferenceTrim | null
}

type CompleteReferenceUploadOptions = {
  workspaceId: string
  projectId: string
  taskId: string
  role: ReferenceRole
  uploadId: string
  input: CompleteReferenceUploadInput
}

function completeReferenceUploadRequest(
  options: CompleteReferenceUploadOptions,
): Promise<ReferenceMutationResult> {
  const { workspaceId, projectId, taskId, role, uploadId, input } = options
  return requestNarration(
    `${taskReferencesPath(workspaceId, projectId, taskId)}/${role}/uploads/${encodeURIComponent(uploadId)}/complete`,
    'POST',
    input,
    parseReferenceMutationEnvelope,
    '完成参考素材上传响应异常',
  )
}

export function completeReferenceUpload(
  ...args: [
    workspaceId: string,
    projectId: string,
    taskId: string,
    role: ReferenceRole,
    uploadId: string,
    input: CompleteReferenceUploadInput,
  ]
): Promise<ReferenceMutationResult> {
  const [workspaceId, projectId, taskId, role, uploadId, input] = args
  return completeReferenceUploadRequest({ workspaceId, projectId, taskId, role, uploadId, input })
}

export function attachReference(
  workspaceId: string,
  projectId: string,
  taskId: string,
  role: ReferenceRole,
  input: {
    expectedVersion: number
    platformVersionId: string
    crop: ReferenceCrop | null
    trim: ReferenceTrim | null
  },
): Promise<ReferenceMutationResult> {
  return requestNarration(
    `${taskReferencesPath(workspaceId, projectId, taskId)}/${role}/attach`,
    'POST',
    input,
    parseReferenceMutationEnvelope,
    '绑定参考素材版本响应异常',
  )
}

export function removeReference(
  workspaceId: string,
  projectId: string,
  taskId: string,
  role: ReferenceRole,
  input: { expectedVersion: number },
): Promise<ReferenceMutationResult> {
  return requestNarration(
    `${taskReferencesPath(workspaceId, projectId, taskId)}/${role}/remove`,
    'POST',
    input,
    parseReferenceMutationEnvelope,
    '移除参考素材响应异常',
  )
}

export function reconfirmReferences(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: { expectedVersion: number },
): Promise<ReferenceReconfirmResult> {
  return requestNarration(
    `${taskReferencesPath(workspaceId, projectId, taskId)}/reconfirm`,
    'POST',
    input,
    parseReferenceReconfirmEnvelope,
    '重新确认参考素材响应异常',
  )
}

export function fetchReferenceReadGrant(
  workspaceId: string,
  projectId: string,
  taskId: string,
  role: ReferenceRole,
): Promise<JmReadGrant> {
  return requestNarration(
    `${taskReferencesPath(workspaceId, projectId, taskId)}/${role}/read-grants`,
    'POST',
    { purpose: 'preview' },
    parseReadGrantEnvelope,
    '参考素材预览授权响应异常',
  )
}

export function extractWardrobe(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: { expectedVersion: number; crop: ReferenceCrop | null },
): Promise<WardrobeExtractionResult> {
  return requestNarration(
    `${taskWardrobePath(workspaceId, projectId, taskId)}/extract`,
    'POST',
    input,
    parseWardrobeExtractionEnvelope,
    '首段上衣参考提取响应异常',
  )
}

export function fetchWardrobeReadGrant(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmReadGrant> {
  return requestNarration(
    `${taskWardrobePath(workspaceId, projectId, taskId)}/read-grants`,
    'POST',
    { purpose: 'preview' },
    parseReadGrantEnvelope,
    '首段上衣参考预览授权响应异常',
  )
}

export function copyAppearance(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: {
    expectedVersion: number
    name?: string | null
    segmentOutfits: { index: number; outfitMode: 'base' | 'custom' | 'pool'; outfitCustom: string }[]
  },
): Promise<JmTask> {
  return requestNarration(
    taskAppearanceCopyPath(workspaceId, projectId, taskId),
    'POST',
    input,
    parseTaskEnvelope,
    '复制换装任务响应异常',
  )
}
