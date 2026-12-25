import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import { ffmpegPathForTests, ffprobePathForTests } from '../../../api/test/support/hypit-fixtures.mts'
import {
  syntheticExternalAudio,
  syntheticNarratedVideo,
} from '../../../api/test/support/sound-http-fixtures.mts'
import { parseSoundState } from '../../lib/sound-parsers.ts'
import type { SoundState } from '../../lib/sound-types.ts'
import { root } from './identity-fixtures.mts'
import {
  closeParts,
  configureFixtures,
  generateProxyBytes,
  sha256Of,
  startEditorRuntime,
  uploadCyAsset,
  type EditorRuntime,
} from './editor-web-infra.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-014')

export type SoundWebServices = {
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  gatewayUrl: string
  simulatorUrl: string
  email: string
  password: string
  cookie: string
  workspaceId: string
  projectId: string
  sourceAssetId: string
  sourceVersionId: string
  sourceSha256: string
  audioAssetId: string
  audioVersionId: string
  audioSha256: string
  close: () => Promise<void>
}

export async function soundScreenshot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

export function soundApiUrl(services: SoundWebServices, suffix = ''): string {
  return `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${services.projectId}/editor/sound${suffix}`
}

export async function readExternalSoundState(services: SoundWebServices): Promise<SoundState> {
  const response = await fetch(soundApiUrl(services), {
    headers: { Accept: 'application/json', Cookie: services.cookie },
  })
  const text = await response.text()
  assert.equal(response.status, 200, `读取动作音效状态失败: ${text}`)
  return parseSoundState(JSON.parse(text) as Record<string, unknown>)
}

type SoundSeed = {
  account: Awaited<ReturnType<typeof createSessionAccount>>
  workspaceId: string
  projectId: string
  source: { assetId: string; versionId: string; sha256: string }
  audio: { assetId: string; versionId: string; sha256: string }
}

function servicesOf(runtime: EditorRuntime, seed: SoundSeed): SoundWebServices {
  let closed = false
  return {
    apiBase: runtime.api.base,
    webBase: runtime.web.base,
    platform: runtime.platform,
    gatewayUrl: runtime.gateway.url,
    simulatorUrl: runtime.simulator.url,
    email: seed.account.email,
    password: permissionPasswords.changed,
    cookie: seed.account.cookie,
    workspaceId: seed.workspaceId,
    projectId: seed.projectId,
    sourceAssetId: seed.source.assetId,
    sourceVersionId: seed.source.versionId,
    sourceSha256: seed.source.sha256,
    audioAssetId: seed.audio.assetId,
    audioVersionId: seed.audio.versionId,
    audioSha256: seed.audio.sha256,
    close: async () => {
      if (closed) return
      closed = true
      await closeParts(runtime)
    },
  }
}

async function prepareSoundSeed(runtime: EditorRuntime): Promise<SoundSeed> {
  const email = 'web-cy-014-owner@example.test'
  const account = await createSessionAccount(runtime.api.base, email, 'CY-014 动作音效用户')
  const workspaceId = await createWorkspace(runtime.api.base, email, 'CY-014 动作音效空间')
  await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
  const project = await createProject(
    runtime.api.base,
    account.cookie,
    workspaceId,
    'cy',
    'CY-014 动作音效项目',
  )
  const sourceBytes = syntheticNarratedVideo()
  const audioBytes = syntheticExternalAudio()
  const source = await uploadCyAsset(runtime.api.base, account.cookie, workspaceId, project.id, {
    bytes: sourceBytes,
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    name: '合成口播视频',
    category: 'video',
    purpose: 'source',
  })
  const audio = await uploadCyAsset(runtime.api.base, account.cookie, workspaceId, project.id, {
    bytes: audioBytes,
    fileName: 'external-sfx.wav',
    contentType: 'audio/wav',
    name: '获准合成外部音效',
    category: 'audio',
    purpose: 'reference',
  })
  return {
    account,
    workspaceId,
    projectId: project.id,
    source: { assetId: source.assetId, versionId: source.versionId, sha256: sha256Of(sourceBytes) },
    audio: { assetId: audio.assetId, versionId: audio.versionId, sha256: sha256Of(audioBytes) },
  }
}

export async function startSoundWebServices(): Promise<SoundWebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const proxyBytes = await generateProxyBytes()
  const runtime = await startEditorRuntime({
    readGrantTtlSeconds: 600,
    partSizeBytes: 1024 * 1024,
    apiLabel: 'CY-014 动作音效与配乐 API',
    batchLabel: 'cy014web',
    extraEnv: {
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  try {
    const seed = await prepareSoundSeed(runtime)
    configureFixtures(runtime.simulator, seed.source.versionId, proxyBytes)
    return servicesOf(runtime, seed)
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}
