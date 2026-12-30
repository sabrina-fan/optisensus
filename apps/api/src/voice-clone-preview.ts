import { isDeepStrictEqual } from 'node:util'
import { accessFail } from './access-policy.js'
import { matchesPreviewGrant } from './asset-preview-grant.js'
import { normalizedContentType } from './asset-views.js'
import type { BudgetReservationRecord } from './budget-records.js'
import { modelTrace } from './model-gateway-budget.js'
import type { SpeechSynthesisRequest } from './mp-006-contract.js'
import type { SpeechSynthesisView } from './mp-006-synthesis-views.js'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import type { SpeechGatewayClient } from './speech-gateway.client.js'

export type PreviewReader = Pick<SpeechGatewayClient, 'lookupSynthesis' | 'getUsageDetail'>
type Preview = {
  caller: PlatformCaller
  reader: PreviewReader
  platform: PlatformAssetsClient
  synthesis: SpeechSynthesisView
  input: SpeechSynthesisRequest
  rows: readonly BudgetReservationRecord[]
  recheck: () => Promise<void>
}
function mismatch(): never {
  accessFail('SPEECH_PREVIEW_UNAVAILABLE', '无法核实原单音频', 409, 'speech_preview_unavailable')
}
async function originalAudio({ synthesis, rows, reader, caller, input }: Preview) {
  const { synthesisId, usageId, audio, completedAt, status, error } = synthesis
  if (status !== 'succeeded' || !completedAt || error || !audio || !usageId) mismatch()
  const key = 'speech_synthesis:' + synthesisId
  if (!rows.length || rows.some((row) => row.metadata?.speechOrder !== key || row.usageId !== usageId))
    mismatch()
  // recover 按绑定任务号回读。签发前再以本人原键比对成品，避免同参数另一单或错版回执。
  const original = await reader.lookupSynthesis(caller, input, modelTrace())
  if (!sameResult(original, synthesis)) mismatch()
  return audio
}
function sameResult(original: SpeechSynthesisView, view: SpeechSynthesisView) {
  return (
    original.status === 'succeeded' &&
    original.completedAt !== null &&
    original.error === null &&
    original.synthesisId === view.synthesisId &&
    original.usageId === view.usageId &&
    original.modelInvocationId === view.modelInvocationId &&
    isDeepStrictEqual(original.audio, view.audio)
  )
}
async function verifyUsage({ reader, caller, synthesis }: Preview, versionId: string) {
  if (!synthesis.usageId) mismatch()
  const detail = await reader.getUsageDetail(caller, synthesis.usageId, modelTrace())
  if (
    detail.usageId !== synthesis.usageId ||
    (detail.assetVersionId !== null && detail.assetVersionId !== versionId)
  )
    mismatch()
  if (detail.subjectKind === 'model_invocation' && detail.subjectId === synthesis.modelInvocationId) return
  if (detail.subjectKind !== 'speech_synthesis' || detail.subjectId !== synthesis.synthesisId) mismatch()
}
export async function issueVoicePreview(request: Preview) {
  const { platform, caller } = request
  const audio = await originalAudio(request)
  const { versionId } = audio
  await verifyUsage(request, versionId)
  const version = await platform.getVersion(caller, versionId)
  if (
    version.versionId !== versionId ||
    version.status !== 'ready' ||
    version.sha256 !== audio.sha256 ||
    version.byteSize !== audio.byteSize ||
    normalizedContentType(version.contentType) !== audio.contentType
  )
    mismatch()
  await request.recheck()
  const until = Date.parse(version.retentionUntil)
  if (!(until > Date.now())) mismatch()
  const grant = await platform.issueReadGrant(caller, versionId, 'preview')
  const expires = Date.parse(grant.expiresAt)
  if (
    !matchesPreviewGrant(grant, versionId, resolveApiConfig(process.env).platform.baseUrl) ||
    !(expires > Date.now() && expires <= until)
  )
    accessFail('PLATFORM_RESPONSE_INVALID', '试听授权无效', 502, 'speech_preview_grant_invalid')
  return {
    url: grant.url,
    method: grant.method,
    purpose: grant.purpose,
    versionId,
    expiresAt: grant.expiresAt,
  }
}
