import { readJsonRecord, safeErrorMessage } from './identity-client.ts'
import { parseBoardPayload } from './script-pairing-parsers.ts'
import type {
  ScriptDraftCorrectionSentence,
  ScriptPairingBoard,
  ScriptSpeechModel,
} from './script-pairing-types.ts'

export function scriptPairingBasePath(workspaceId: string, projectId: string) {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/script-pairings`
}

export class ScriptPairingApiError extends Error {
  override readonly name = 'ScriptPairingApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

function requestBody(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

async function requestBoard(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<ScriptPairingBoard> {
  let response: Response
  try {
    response = await fetch(path, { ...init, cache: 'no-store', credentials: 'same-origin' })
  } catch {
    throw new ScriptPairingApiError('SCRIPT_PAIRING_NETWORK_ERROR', '网络异常，请稍后重试', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'SCRIPT_PAIRING_REQUEST_FAILED'
    throw new ScriptPairingApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new ScriptPairingApiError('SCRIPT_PAIRING_RESPONSE_INVALID', fallback, response.status)
  try {
    return parseBoardPayload(payload)
  } catch {
    throw new ScriptPairingApiError('SCRIPT_PAIRING_RESPONSE_INVALID', fallback, response.status)
  }
}

export function fetchScriptPairingBoard(base: string): Promise<ScriptPairingBoard> {
  return requestBoard(base, undefined, '原片配稿加载失败')
}

export function addScriptPairingVideo(
  base: string,
  input: { assetId: string; versionId: string; fileName: string },
): Promise<ScriptPairingBoard> {
  return requestBoard(`${base}/videos`, requestBody(input), '添加原片失败')
}

export function addScriptPairingScript(
  base: string,
  input: { fileName: string; content: string },
): Promise<ScriptPairingBoard> {
  return requestBoard(`${base}/scripts`, requestBody(input), '添加文案失败')
}

export function renameScriptPairingScript(
  base: string,
  scriptId: string,
  fileName: string,
): Promise<ScriptPairingBoard> {
  return requestBoard(
    `${base}/scripts/${encodeURIComponent(scriptId)}/rename`,
    requestBody({ fileName }),
    '文案改名失败',
  )
}

export function removeScriptPairingScript(base: string, scriptId: string): Promise<ScriptPairingBoard> {
  return requestBoard(
    `${base}/scripts/${encodeURIComponent(scriptId)}/remove`,
    { method: 'POST', headers: { Accept: 'application/json' }, body: '{}' },
    '移除文案失败',
  )
}

export function chooseScriptPairing(
  base: string,
  videoId: string,
  choice: { choice: 'auto' | 'none' } | { choice: 'script'; scriptId: string },
): Promise<ScriptPairingBoard> {
  return requestBoard(
    `${base}/videos/${encodeURIComponent(videoId)}/choice`,
    requestBody(choice),
    '选择文案失败',
  )
}

export function saveScriptPairingManuscript(
  base: string,
  videoId: string,
  text: string,
): Promise<ScriptPairingBoard> {
  return requestBoard(
    `${base}/videos/${encodeURIComponent(videoId)}/manuscript`,
    requestBody({ text }),
    '保存手稿失败',
  )
}

export function transcribeScriptPairingVideo(
  base: string,
  videoId: string,
  model: ScriptSpeechModel,
  pairedScriptId?: string,
): Promise<ScriptPairingBoard> {
  return requestBoard(
    `${base}/videos/${encodeURIComponent(videoId)}/transcriptions`,
    requestBody({ model, pairedScriptId }),
    '提交转写失败',
  )
}

export function refreshScriptPairingDraft(base: string, videoId: string): Promise<ScriptPairingBoard> {
  return requestBoard(
    `${base}/videos/${encodeURIComponent(videoId)}/draft/refresh`,
    { method: 'POST', headers: { Accept: 'application/json' }, body: '{}' },
    '刷新底稿失败',
  )
}

export function saveScriptPairingCorrections(
  base: string,
  videoId: string,
  sentences: ScriptDraftCorrectionSentence[],
): Promise<ScriptPairingBoard> {
  return requestBoard(
    `${base}/videos/${encodeURIComponent(videoId)}/draft/corrections`,
    requestBody({ sentences }),
    '保存校订失败',
  )
}

export function scriptPairingErrorText(cause: unknown, fallback: string): string {
  if (cause instanceof ScriptPairingApiError) return `${cause.message}（${cause.code}）`
  if (cause instanceof Error && cause.message.length > 0) return cause.message
  return fallback
}
