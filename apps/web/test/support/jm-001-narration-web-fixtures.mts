import { createHash } from 'node:crypto'
import type { Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import { budgetEntitlementId, configureWebModelBudget } from './model-budget-web-api.mts'
import { speechProfileParameters } from '../../../api/test/support/jm-004-transcription-fixtures.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  permissionApiRequest,
} from './permissions-web-api.mts'

export type NarrationAccounts = {
  email: string
  viewerEmail: string
  ownerCookie: string
  ownerUserId: string
  viewerCookie: string
  viewerUserId: string
  workspaceId: string
  namespace: string
  projectId: string
  authorizedLibraryId: string
  expiredLibraryId: string
  authorizedLibraryName: string
  expiredLibraryName: string
}

const PRIMARY_PARAMS = {
  prompt: { type: 'string' as const, required: true, minLength: 1, maxLength: 4000 },
  duration: { type: 'integer' as const, required: false, min: 5, max: 30, default: 10 },
  durationSec: { type: 'integer' as const, required: false, min: 1, max: 30 },
  ratio: { type: 'enum' as const, required: false, enum: ['720p', '480p'], default: '720p' },
  seed: { type: 'number' as const, required: false, min: 0, max: 1 },
  muted: { type: 'boolean' as const, required: false, default: false },
  draft: { type: 'boolean' as const, required: false },
  omniReferenceTaskType: {
    type: 'enum' as const,
    required: false,
    enum: ['auto', 'reference', 'edit', 'extend'],
  },
}

function seedProfiles(simulator: Mp005Simulator, namespace: string): void {
  simulator.seedCredential(namespace, {
    alias: 'vendor-video',
    provider: 'http',
    mode: 'encrypted',
    secret: 'synthetic-secret-jm-vendor-web',
  })
  simulator.seedProfile(namespace, {
    purpose: 'video.generate',
    profileKey: 'video-primary',
    displayName: '合成视频主模型',
    modelId: 'synthetic-video-v1',
    provider: 'http',
    credentialAlias: 'vendor-video',
    capabilities: ['video.generate'],
    parameters: PRIMARY_PARAMS,
    generation: {
      kinds: ['video'],
      aspectRatios: ['9:16', '16:9'],
      resolutions: ['480p', '720p', '1080p'],
      maxCount: 1,
      referenceRoles: ['reference', 'first_frame', 'last_frame', 'video_reference', 'audio_reference'],
      maxReferences: 8,
      workflows: [],
    },
    rateLimit: { maxRequests: 10, windowMs: 60_000 },
  })
  for (const [profileKey, displayName, modelId] of [
    ['video-revoked', '合成撤权模型', 'synthetic-video-revoked'],
    ['video-disabled', '合成停用模型', 'synthetic-video-disabled'],
    ['video-expired', '合成过期模型', 'synthetic-video-expired'],
  ] as const) {
    simulator.seedProfile(namespace, {
      purpose: 'video.generate',
      profileKey,
      displayName,
      modelId,
      provider: 'http',
      credentialAlias: 'vendor-video',
      capabilities: ['video.generate'],
      parameters: { prompt: { type: 'string', required: true } },
    })
  }
  simulator.seedProfile(namespace, {
    purpose: 'text.generate',
    profileKey: 'text-other',
    displayName: '合成文本模型',
    modelId: 'synthetic-text-v1',
    parameters: {},
  })
  simulator.setAuthorization(namespace, 'video-revoked', 'revoked', null)
  simulator.setProfileEnabled(namespace, 'video-disabled', false)
  simulator.setAuthorization(namespace, 'video-expired', 'active', '2020-01-01T00:00:00.000Z')
}

const speechModels = {
  'speech.transcribe': 'synthetic-speech-v1',
  'speech.analyze': 'synthetic-speech-analysis-v1',
} as const

export async function configureNarrationSpeechBudget(
  services: NarrationAccounts & { apiBase: string },
  operation: keyof typeof speechModels,
): Promise<void> {
  await configureWebModelBudget(
    services.apiBase,
    { cookie: services.ownerCookie, userId: services.ownerUserId },
    {
      workspaceId: services.workspaceId,
      workbench: 'jm',
      model: speechModels[operation],
      operation,
      taskKind: 'speech',
    },
  )
}

export async function configureSegmentReviewBudgets(
  services: NarrationAccounts & { apiBase: string },
): Promise<void> {
  await configureNarrationSpeechBudget(services, 'speech.transcribe')
  await configureNarrationSpeechBudget(services, 'speech.analyze')
}

function seedSpeechTranscribeProfiles(simulator: Mp005Simulator, namespace: string): void {
  simulator.seedProfile(namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-primary',
    displayName: '合成语音转写模型',
    modelId: speechModels['speech.transcribe'],
    provider: 'http',
    credentialAlias: 'vendor-speech',
    capabilities: ['speech.transcribe'],
    parameters: speechProfileParameters,
  })
  for (const [profileKey, displayName, modelId] of [
    ['speech-revoked', '合成撤权语音模型', 'synthetic-speech-revoked'],
    ['speech-disabled', '合成停用语音模型', 'synthetic-speech-disabled'],
    ['speech-expired', '合成过期语音模型', 'synthetic-speech-expired'],
  ] as const) {
    simulator.seedProfile(namespace, {
      purpose: 'speech.transcribe',
      profileKey,
      displayName,
      modelId,
      provider: 'http',
      credentialAlias: 'vendor-speech',
      capabilities: ['speech.transcribe'],
      parameters: speechProfileParameters,
    })
  }
  simulator.setAuthorization(namespace, 'speech-revoked', 'revoked', null)
  simulator.setAuthorization(namespace, 'speech-expired', 'active', '2020-01-01T00:00:00.000Z')
  simulator.setProfileEnabled(namespace, 'speech-disabled', false)
}

export function seedSpeechAnalysisProfile(
  simulator: Mp005Simulator,
  namespace: string,
  profileKey: 'speech-analysis-primary' | 'analysis-default',
): void {
  simulator.seedProfile(namespace, {
    purpose: 'speech.analyze',
    profileKey,
    displayName: '合成语音分析模型',
    modelId: speechModels['speech.analyze'],
    provider: 'http',
    credentialAlias: 'vendor-speech',
    capabilities: ['speech.analyze'],
    parameters: {},
  })
}

function seedSpeechAnalysisProfiles(simulator: Mp005Simulator, namespace: string): void {
  seedSpeechAnalysisProfile(simulator, namespace, 'speech-analysis-primary')
  for (const [profileKey, displayName, modelId] of [
    ['speech-analysis-revoked', '合成撤权语音分析模型', 'synthetic-speech-analysis-revoked'],
    ['speech-analysis-disabled', '合成停用语音分析模型', 'synthetic-speech-analysis-disabled'],
    ['speech-analysis-expired', '合成过期语音分析模型', 'synthetic-speech-analysis-expired'],
  ] as const) {
    simulator.seedProfile(namespace, {
      purpose: 'speech.analyze',
      profileKey,
      displayName,
      modelId,
      provider: 'http',
      credentialAlias: 'vendor-speech',
      capabilities: ['speech.analyze'],
      parameters: {},
    })
  }
  simulator.setAuthorization(namespace, 'speech-analysis-revoked', 'revoked', null)
  simulator.setAuthorization(namespace, 'speech-analysis-expired', 'active', '2020-01-01T00:00:00.000Z')
  simulator.setProfileEnabled(namespace, 'speech-analysis-disabled', false)
}

function seedSpeechProfiles(simulator: Mp005Simulator, namespace: string): void {
  simulator.seedCredential(namespace, {
    alias: 'vendor-speech',
    provider: 'http',
    mode: 'encrypted',
    secret: 'synthetic-secret-jm-speech',
  })
  seedSpeechTranscribeProfiles(simulator, namespace)
  seedSpeechAnalysisProfiles(simulator, namespace)
}

async function setBudget(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  input: {
    entitlementId: string
    userId: string
    model: string
    unit: string
    limitAmount?: number
    limitAmountCny?: { currency: 'CNY'; amount: string }
  },
): Promise<void> {
  const response = await permissionApiRequest(
    apiBase,
    `/v1/workbench/workspaces/${workspaceId}/workbenches/jm/usage/budgets`,
    { method: 'PUT', cookie, body: input },
  )
  if (response.status !== 200) throw new Error(`设置预算失败: ${response.text}`)
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function libraryPath(workspaceId: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/jm/jm/library`
}

async function uploadMedia(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  libraryId: string,
  input: { role: 'person' | 'voice'; fileName: string; contentType: string; bytes: Buffer },
): Promise<void> {
  const base = `${libraryPath(workspaceId)}/${libraryId}`
  const started = await permissionApiRequest(apiBase, `${base}/uploads`, {
    method: 'POST',
    cookie,
    body: {
      role: input.role,
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: input.bytes.length,
    },
  })
  if (started.status !== 201) throw new Error(`创建上传失败: ${started.text}`)
  const upload = started.body.upload as {
    uploadId: string
    partSizeBytes: number
    partCount: number
    uploadGrant: { url: string; method: string }
  }
  const parts: Buffer[] = []
  for (let offset = 0; offset < input.bytes.length; offset += upload.partSizeBytes) {
    parts.push(input.bytes.subarray(offset, offset + upload.partSizeBytes))
  }
  if (parts.length !== upload.partCount) throw new Error('分片数量不一致')
  for (const [index, part] of parts.entries()) {
    const separator = upload.uploadGrant.url.includes('?') ? '&' : '?'
    const put = await fetch(`${upload.uploadGrant.url}${separator}partNumber=${index + 1}`, {
      method: upload.uploadGrant.method,
      headers: { 'Content-Type': input.contentType },
      body: part as unknown as BodyInit,
    })
    if (put.status !== 200) throw new Error(`分片 ${index + 1} 上传失败: ${await put.text()}`)
  }
  const completed = await permissionApiRequest(apiBase, `${base}/uploads/${upload.uploadId}/complete`, {
    method: 'POST',
    cookie,
    body: { sha256: sha256Hex(input.bytes) },
  })
  if (completed.status !== 201) throw new Error(`完成上传失败: ${completed.text}`)
}

export async function createLibrary(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  input: { name: string; validUntil: string | null; tourPortrait?: Buffer; voiceWav?: Buffer },
): Promise<string> {
  const created = await permissionApiRequest(apiBase, libraryPath(workspaceId), {
    method: 'POST',
    cookie,
    body: {
      name: input.name,
      purpose: input.tourPortrait ? 'tour' : 'narration',
      authorization: { allowedProjects: 'all', externalTransmission: true, validUntil: input.validUntil },
    },
  })
  if (created.status !== 201) throw new Error(`创建素材库失败: ${created.text}`)
  const libraryId = (created.body.library as { id: string }).id
  await uploadMedia(apiBase, cookie, workspaceId, libraryId, {
    role: 'person',
    fileName: '合成人物.mp4',
    contentType: 'video/mp4',
    bytes: input.tourPortrait ?? Buffer.from('synthetic-jm-person-web-0001', 'utf8'),
  })
  await uploadMedia(apiBase, cookie, workspaceId, libraryId, {
    role: 'voice',
    fileName: input.voiceWav ? '合成音色.wav' : '合成音色.mp3',
    contentType: input.voiceWav ? 'audio/wav' : 'audio/mpeg',
    bytes: input.voiceWav ?? Buffer.from('synthetic-jm-voice-web-0001', 'utf8'),
  })
  return libraryId
}

export async function prepareNarrationAccounts(
  apiBase: string,
  simulator: Mp005Simulator,
  options: { email?: string; viewerEmail?: string } = {},
): Promise<NarrationAccounts> {
  const email = options.email ?? 'web-jm-001-owner@example.test'
  const account = await createSessionAccount(apiBase, email, 'JM-001 所有者')
  const workspaceId = await createWorkspace(apiBase, email, 'JM-001 口播空间')
  const namespace = await grantEntitlement(apiBase, account.cookie, workspaceId, 'jm')
  const project = await createProject(apiBase, account.cookie, workspaceId, 'jm', 'JM-001 口播项目')
  seedProfiles(simulator, namespace)
  seedSpeechProfiles(simulator, namespace)
  const entitlementId = await budgetEntitlementId(apiBase, account.cookie, workspaceId, 'jm')
  await setBudget(apiBase, account.cookie, workspaceId, {
    entitlementId,
    userId: account.userId,
    model: 'synthetic-video-v1',
    unit: 'provider_fee_micros',
    limitAmountCny: { currency: 'CNY', amount: '5.000000' },
  })
  await setBudget(apiBase, account.cookie, workspaceId, {
    entitlementId,
    userId: account.userId,
    model: 'synthetic-video-v1',
    unit: 'compute_ms',
    limitAmount: 120_000,
  })
  const authorizedLibraryName = '口播授权素材'
  const expiredLibraryName = '口播过期素材'
  const authorizedLibraryId = await createLibrary(apiBase, account.cookie, workspaceId, {
    name: authorizedLibraryName,
    validUntil: null,
  })
  const expiredLibraryId = await createLibrary(apiBase, account.cookie, workspaceId, {
    name: expiredLibraryName,
    validUntil: '2020-01-01T00:00:00.000Z',
  })
  const viewerEmail = options.viewerEmail ?? 'web-jm-001-viewer@example.test'
  const viewer = await createSessionAccount(apiBase, viewerEmail, 'JM-001 只读成员')
  const invitationId = await inviteMember(apiBase, account.cookie, workspaceId, viewerEmail, 'viewer')
  await acceptInvitation(apiBase, viewer.cookie, invitationId)
  return {
    email,
    ownerCookie: account.cookie,
    ownerUserId: account.userId,
    viewerEmail,
    viewerCookie: viewer.cookie,
    viewerUserId: viewer.userId,
    workspaceId,
    namespace,
    projectId: project.id,
    authorizedLibraryId,
    expiredLibraryId,
    authorizedLibraryName,
    expiredLibraryName,
  }
}
