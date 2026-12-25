import { editorBasePath } from './editor-client.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import {
  parseSoundComparisonPayload,
  parseSoundExportPayload,
  parseSoundState,
  parseSoundVerificationPayload,
} from './sound-parsers.ts'
import type { SoundComparison, SoundExportRecord, SoundState, SoundVerification } from './sound-types.ts'
import type { SoundSaveRequestBody } from './sound-draft-types.ts'

class SoundApiError extends Error {
  override readonly name = 'SoundApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function soundBasePath(workspaceId: string, projectId: string): string {
  return `${editorBasePath(workspaceId, projectId)}/sound`
}

function postJson(body: unknown): RequestInit {
  return {
    method: 'POST',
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
    const code = typeof payload?.code === 'string' ? payload.code : 'SOUND_REQUEST_FAILED'
    throw new SoundApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new SoundApiError('SOUND_RESPONSE_INVALID', fallback, response.status)
  return payload
}

export async function fetchSoundState(base: string): Promise<SoundState> {
  const payload = await requestObject(base, undefined, '动作音效与配乐加载失败')
  return parseSoundState(payload)
}

export async function saveSoundRevision(base: string, body: SoundSaveRequestBody): Promise<SoundState> {
  const payload = await requestObject(`${base}/revisions`, postJson(body), '音效修订保存失败')
  return parseSoundState(payload)
}

export async function exportSoundRevision(base: string, revision: number): Promise<SoundExportRecord> {
  const payload = await requestObject(
    `${base}/revisions/${encodeURIComponent(String(revision))}/exports`,
    postJson({}),
    '混音导出失败',
  )
  return parseSoundExportPayload(payload)
}

export async function verifySoundExport(base: string, exportId: string): Promise<SoundVerification> {
  const payload = await requestObject(
    `${base}/exports/${encodeURIComponent(exportId)}/verify`,
    postJson({}),
    '混音复核失败',
  )
  return parseSoundVerificationPayload(payload)
}

export async function compareSoundExports(
  base: string,
  left: string,
  right: string,
): Promise<SoundComparison> {
  const query = new URLSearchParams({ left, right })
  const payload = await requestObject(`${base}/compare?${query.toString()}`, undefined, '混音对比失败')
  return parseSoundComparisonPayload(payload)
}

export function soundErrorText(cause: unknown, fallback: string): string {
  if (cause instanceof SoundApiError) return `${cause.message}（${cause.code}）`
  if (cause instanceof Error && cause.message.length > 0) return cause.message
  return fallback
}
