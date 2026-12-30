import { isDeepStrictEqual } from 'node:util'
import { issueVoicePreview, type PreviewReader } from './voice-clone-preview.js'
import { accessFail, type AccessResult } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import { normalizedContentType } from './asset-views.js'
import { modelMeterOnly } from './budget-policy.js'
import type { BudgetedCallService } from './budgeted-call.service.js'
import type { IdentityService } from './identity.service.js'
import { createPlatformAssets, modelTrace, type AuthorizedModelCall } from './model-gateway-budget.js'
import type { ModelGatewayClient } from './model-gateway.client.js'
import { sha256Hex } from './mp-003-contract.js'
import { resolveAuthorizedSample } from './mp-005-sample.js'
import type { SpeechGatewayApi } from './platform-gateway-types.js'
import type { TaskStore } from './task-store.js'
import { voiceModel, voiceSynthesis, type VoiceCommand } from './voice-clone-contract.js'
import { authorizedVoiceInput } from './voice-clone-guard.js'
import { voiceStatus } from './voice-clone-orders.js'

type Project = {
  call: AuthorizedModelCall
  assets: AssetStore
  store: TaskStore
  client: ModelGatewayClient
  identity: IdentityService
  speech: SpeechGatewayApi
  previewReader: () => PreviewReader
  authorize: () => Promise<AuthorizedModelCall>
  budgeted: BudgetedCallService
}
function forbidden(): never {
  accessFail('ASSET_FORBIDDEN', '需要当前项目授权的 WAV 原件', 403, 'voice_asset_denied')
}
function verifyOriginal(version: import('./platform-assets.client.js').PlatformVersion, versionId: string) {
  if (
    version.versionId !== versionId ||
    version.retentionClass !== 'original' ||
    version.status !== 'ready' ||
    normalizedContentType(version.contentType) !== 'audio/wav'
  )
    forbidden()
}
async function audioSource(
  { assets, call, identity }: Project,
  { assetId, versionId, action }: VoiceCommand,
) {
  const { scope, caller, userId } = call
  const { workspaceId, ownerNamespace, projectId } = scope
  const sample = await resolveAuthorizedSample(assets, scope, assetId, versionId)
  if (sample.mediaType !== 'audio/wav' || !/^[0-9a-f]{64}$/u.test(sample.digest)) forbidden()
  const links = await assets.versionLinksForAsset(assetId, workspaceId, ownerNamespace)
  const link = links.find((row) => row.platformVersionId === versionId)
  const version = await createPlatformAssets(identity).getVersion(caller, versionId)
  verifyOriginal(version, versionId)
  if (action === 'preview' && !(Date.parse(version.retentionUntil) > Date.now())) forbidden()
  const { sha256, byteSize } = version
  if (
    sha256 !== sample.digest ||
    byteSize !== link?.byteSize ||
    !Number.isSafeInteger(byteSize) ||
    byteSize <= 0
  )
    forbidden()
  const scopeDigest = sha256Hex(
    JSON.stringify([ownerNamespace, userId, workspaceId, projectId, assetId, versionId, sha256]),
  )
  return { scopeDigest, assetVersionId: versionId, audioSha256: sha256, audioByteSize: byteSize }
}
async function synthesisOrder(
  project: Project,
  command: Extract<VoiceCommand, { text: string }>,
  digest: string,
  invocationId: string,
  model: ReturnType<typeof voiceModel>,
) {
  const {
    call: { scope, userId, caller },
    store,
    speech,
    budgeted,
  } = project
  const key = command.idempotencyKey
  const suffix = /^[0-9a-f]{32}$/u.test(key) ? key : sha256Hex(key).slice(0, 32)
  const input = voiceSynthesis(command, model, 'vcs-' + digest + '-' + suffix, invocationId)
  authorizedVoiceInput(input.synthesis)
  const binding = () =>
    budgeted.speechReplay({
      kind: 'speech_synthesis',
      input,
      scope,
      userId,
      operation: 'lookup',
    })
  const { rows } = await binding()
  if (rows.length) {
    const synthesis = await speech.lookupSynthesis(caller, input, modelTrace())
    // 丢回执后的首次查回可能刚补齐任务号和用量号，按查回后的绑定核验。
    const current = command.action === 'preview' ? (await binding()).rows : rows
    return { synthesis, input, rows: current }
  }
  if (command.action !== 'synthesize')
    accessFail('SPEECH_NOT_FOUND', '未找到合成原单', 404, 'voice_order_missing')
  if (!modelMeterOnly(scope.workbench) && (await store.quoteBudgetMode(scope, userId, null)) !== 'required')
    accessFail('BUDGET_ACCOUNT_MISSING', '声音复刻需要持久化计量记录', 409, 'voice_meter_required')
  return { synthesis: await speech.submitSynthesis(caller, input, modelTrace()), input, rows }
}
export async function executeVoiceClone(project: Project, command: VoiceCommand): Promise<AccessResult> {
  const { call, client } = project
  const source = await audioSource(project, command)
  const trace = modelTrace()
  const selected = async (purpose: 'speech.enroll' | 'speech.synthesize', key: string) =>
    voiceModel(await client.listCapabilities(call.caller, { purpose }, trace), purpose, key)
  const model = await selected('speech.enroll', command.enrollmentProfileKey)
  const voice = await voiceStatus({ ...project, trace, model, source }, command)
  if ('synthesisProfileKey' in command) {
    if (voice.state !== 'ready') accessFail('VOICE_NOT_READY', '声音尚不可用', 409, 'voice_not_ready')
    const profile = await selected('speech.synthesize', command.synthesisProfileKey)
    const order = await synthesisOrder(project, command, source.scopeDigest, voice.invocationId, profile)
    const { synthesis } = order
    if (command.action === 'preview') {
      const grant = await issueVoicePreview({
        ...order,
        reader: project.previewReader(),
        caller: call.caller,
        platform: createPlatformAssets(project.identity),
        recheck: async () => {
          if (!isDeepStrictEqual(call, await project.authorize())) forbidden()
          if (!isDeepStrictEqual(source, await audioSource(project, command))) forbidden()
          const enrollment = await selected('speech.enroll', command.enrollmentProfileKey)
          const current = await selected('speech.synthesize', command.synthesisProfileKey)
          if (!isDeepStrictEqual(enrollment, model) || !isDeepStrictEqual(current, profile))
            accessFail('MODEL_CONFIG_CHANGED', '模型配置已更新', 409, 'model_config_changed')
        },
      })
      return { status: 200, body: { status: 'ok', synthesis, grant } }
    }
    return { status: command.action === 'recover' ? 200 : 202, body: { status: 'ok', synthesis } }
  }
  const { state, revision } = voice
  return { status: state === 'pending' ? 202 : 200, body: { status: 'ok', voice: { state, revision } } }
}
