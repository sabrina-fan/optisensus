import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import {
  chromiumPathForTests,
  ffmpegPathForTests,
  ffprobePathForTests,
} from '../../../api/test/support/hypit-fixtures.mts'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import type { Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import type { Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import { root } from './identity-fixtures.mts'
import {
  closeParts,
  configureFixtures,
  sha256Of,
  startEditorRuntime,
  uploadCyAsset,
  type EditorRuntime,
  type UploadedAsset,
} from './editor-web-infra.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  type ProjectView,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'
import { seedFreeCreation } from './studio-free-seed.mts'

export const qaCyEvidenceDir = resolve(root, '.scratch/delivery/evidence/qa-cy')

export type QaCyServices = {
  runtime: EditorRuntime
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  simulator: Mp003Simulator
  modelsSimulator: Mp005Simulator
  speechSimulator: Mp005Simulator
  email: string
  password: string
  cookie: string
  userId: string
  workspaceId: string
  namespace: string
  allowedOrigins: string[]
  close: () => Promise<void>
}

export type QaProject = ProjectView & { sourceAssetId?: string; sourceVersionId?: string }

export async function qaApi(
  services: Pick<QaCyServices, 'apiBase' | 'cookie'>,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown>; text: string }> {
  const response = await fetch(`${services.apiBase}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      Cookie: services.cookie,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  let parsed: unknown = {}
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = {}
  }
  const record =
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  return { status: response.status, body: record, text }
}

async function seedProfiles(runtime: EditorRuntime, namespace: string): Promise<void> {
  const simulator = runtime.modelsSimulator
  assert.ok(simulator, 'QA-CY 需要本地模型模拟器')
  simulator.seedCredential(namespace, {
    alias: 'qa-cy-speech-cred',
    provider: 'http',
    mode: 'encrypted',
    secret: 'synthetic-secret-qa-cy',
  })
  simulator.seedProfile(namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-a-basic',
    displayName: '合成口播转写 A',
    modelId: 'asr-synthetic-v1',
    provider: 'http',
    credentialAlias: 'qa-cy-speech-cred',
    capabilities: ['speech.transcribe'],
    parameters: {
      language: { type: 'enum', enum: ['zh', 'en'], default: 'zh' },
      punctuation: { type: 'boolean', default: true },
    },
  })
  simulator.seedProfile(namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-b-alt',
    displayName: '合成口播转写 B',
    modelId: 'asr-synthetic-alt',
    provider: 'http',
    credentialAlias: 'qa-cy-speech-cred',
    capabilities: ['speech.transcribe'],
    parameters: {
      language: { type: 'enum', enum: ['en', 'zh'], default: 'en' },
    },
  })
  seedLProfile(simulator, namespace, {
    profileKey: 'recipe-patch-default',
    modelId: 'vendor-recipe-patch-v1',
    purpose: 'recipe.patch',
    capabilities: ['recipe.patch'],
    parameters: {},
  })
}

export async function startQaCyServices(label = 'QA-CY 验收'): Promise<QaCyServices> {
  await mkdir(qaCyEvidenceDir, { recursive: true })
  const runtime = await startEditorRuntime({
    readGrantTtlSeconds: 600,
    partSizeBytes: 1024 * 1024,
    models: true,
    batchLabel: 'qacyweb',
    apiLabel: `${label} API`,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  try {
    const email = 'qa-cy-owner@example.test'
    const account = await createSessionAccount(runtime.api.base, email, 'QA-CY 独立验收用户')
    const workspaceId = await createWorkspace(runtime.api.base, email, 'QA-CY 独立验收空间')
    const namespace = await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
    await seedProfiles(runtime, namespace)
    await seedFreeCreation(runtime, namespace, account.cookie, workspaceId)
    const simulator = runtime.modelsSimulator
    assert.ok(simulator)
    const allowedOrigins = [
      new URL(runtime.platform.url).origin,
      new URL(runtime.gateway.url).origin,
      new URL(runtime.simulator.url).origin,
      new URL(runtime.web.base).origin,
      new URL(simulator.url).origin,
    ]
    let closed = false
    return {
      runtime,
      apiBase: runtime.api.base,
      webBase: runtime.web.base,
      platform: runtime.platform,
      simulator: runtime.simulator,
      modelsSimulator: simulator,
      speechSimulator: simulator,
      email,
      password: permissionPasswords.changed,
      cookie: account.cookie,
      userId: account.userId,
      workspaceId,
      namespace,
      allowedOrigins,
      close: async () => {
        if (closed) return
        closed = true
        await closeParts(runtime)
      },
    }
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}

export async function qaCreateProject(services: QaCyServices, name: string): Promise<QaProject> {
  return createProject(services.apiBase, services.cookie, services.workspaceId, 'cy', name)
}

export async function qaUploadAsset(
  services: QaCyServices,
  projectId: string,
  input: {
    bytes: Buffer
    fileName: string
    contentType: string
    name: string
    category: string
    purpose: string
  },
): Promise<UploadedAsset> {
  return uploadCyAsset(services.apiBase, services.cookie, services.workspaceId, projectId, input)
}

export async function qaUploadSyntheticSource(
  services: QaCyServices,
  projectId: string,
): Promise<UploadedAsset & { bytes: Buffer }> {
  const bytes = await readFile(resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png'))
  const asset = await qaUploadAsset(services, projectId, {
    bytes,
    fileName: 'source-rounded.png',
    contentType: 'image/png',
    name: 'QA 合成素材',
    category: 'image',
    purpose: 'reference',
  })
  return { ...asset, bytes }
}

export async function qaUploadVideoAsset(
  services: QaCyServices,
  projectId: string,
  bytes: Buffer,
  fileName: string,
  dimensions: { width: number; height: number; fps: number; durationMs: number },
): Promise<UploadedAsset> {
  const asset = await qaUploadAsset(services, projectId, {
    bytes,
    fileName,
    contentType: 'video/mp4',
    name: `${fileName} 合成视频`,
    category: 'video',
    purpose: 'source',
  })
  configureFixtures(services.simulator, asset.versionId, bytes, dimensions)
  return asset
}

export function sha256OfBytes(bytes: Buffer): string {
  return sha256Of(bytes)
}
