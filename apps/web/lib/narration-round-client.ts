import { narrationTasksPath, requestNarration } from './narration-client.ts'
import type { JmReadGrant } from './narration-types.ts'
import { parseReadGrantEnvelope } from './narration-prompt-parse.ts'
import { parseDraftEnvelope } from './narration-draft-parse.ts'
import type { NarrationDraftSaveInput, ParsedNarrationDraft } from './narration-draft-types.ts'
import {
  parseEditScriptEnvelope,
  parseRestartEnvelope,
  parseRoundRecordEnvelope,
  parseRoundsEnvelope,
  parseSaveTemplateEnvelope,
} from './narration-round-parse.ts'
import type {
  JmEditScript,
  JmRestartResult,
  JmRoundRecord,
  JmRoundsView,
  JmSaveTemplateResult,
} from './narration-round-types.ts'

function taskPath(workspaceId: string, projectId: string, taskId: string): string {
  return `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}`
}

export function fetchNarrationDraft(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<ParsedNarrationDraft | null> {
  return requestNarration(
    `${taskPath(workspaceId, projectId, taskId)}/draft`,
    'GET',
    undefined,
    parseDraftEnvelope,
    '编辑草稿响应异常',
  )
}

export function saveNarrationDraft(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: NarrationDraftSaveInput,
): Promise<ParsedNarrationDraft> {
  return requestNarration(
    `${taskPath(workspaceId, projectId, taskId)}/draft`,
    'POST',
    input,
    (payload) => {
      const parsed = parseDraftEnvelope(payload)
      return parsed === null ? undefined : parsed
    },
    '保存编辑草稿响应异常',
  )
}

export function restartNarrationTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: Record<string, unknown>,
): Promise<JmRestartResult> {
  return requestNarration(
    `${taskPath(workspaceId, projectId, taskId)}/restart`,
    'POST',
    input,
    parseRestartEnvelope,
    '重新制作响应异常',
  )
}

export function fetchNarrationRounds(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmRoundsView> {
  return requestNarration(
    `${taskPath(workspaceId, projectId, taskId)}/rounds`,
    'GET',
    undefined,
    (payload) => {
      const value = parseRoundsEnvelope(payload)
      return value?.taskId === taskId ? value : undefined
    },
    '历史轮次响应异常',
  )
}

export function fetchNarrationRoundRecord(
  workspaceId: string,
  projectId: string,
  taskId: string,
  roundKey: string,
): Promise<JmRoundRecord> {
  return requestNarration(
    `${taskPath(workspaceId, projectId, taskId)}/rounds/${encodeURIComponent(roundKey)}/record`,
    'GET',
    undefined,
    (payload) => {
      const value = parseRoundRecordEnvelope(payload)
      return value?.record.task_id === taskId && value.record.round_key === roundKey ? value : undefined
    },
    '历史记录响应异常',
  )
}

export function fetchNarrationRoundReadGrant(
  workspaceId: string,
  projectId: string,
  taskId: string,
  roundKey: string,
  input: { kind: 'full_video' | 'segment'; segment_index?: number; purpose?: 'preview' | 'transfer' },
): Promise<JmReadGrant> {
  return requestNarration(
    `${taskPath(workspaceId, projectId, taskId)}/rounds/${encodeURIComponent(roundKey)}/read-grants`,
    'POST',
    input,
    (payload) => parseReadGrantEnvelope(payload, input.purpose),
    '历史媒体授权响应异常',
  )
}

export function fetchNarrationEditScript(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmEditScript> {
  return requestNarration(
    `${taskPath(workspaceId, projectId, taskId)}/edit-script`,
    'GET',
    undefined,
    (payload) => {
      const value = parseEditScriptEnvelope(payload)
      return value?.export.task_id === taskId ? value : undefined
    },
    '剪辑稿导出响应异常',
  )
}

export function saveNarrationAsTemplate(
  workspaceId: string,
  projectId: string,
  taskId: string,
  name?: string,
): Promise<JmSaveTemplateResult> {
  const body = name === undefined || name.trim().length === 0 ? {} : { name: name.trim() }
  return requestNarration(
    `${taskPath(workspaceId, projectId, taskId)}/save-as-template`,
    'POST',
    body,
    parseSaveTemplateEnvelope,
    '保存素材模板响应异常',
  )
}
