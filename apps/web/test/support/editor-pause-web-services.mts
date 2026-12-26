import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import { pauseTrimMedia } from '../../../api/test/support/editor-pause-media.mts'
import type { Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import type { Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import { resolveTools } from '../../../api/src/render/engine-support.ts'
import { readProjectZip } from '../../../api/src/editor-delivery/zip.ts'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import { root } from './identity-fixtures.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './permissions-web-api.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'
import {
  closeParts,
  configureFixtures,
  generateProxyBytes,
  startEditorRuntime,
  uploadCyAsset,
  type EditorRuntime,
  type UploadedAsset,
} from './editor-web-infra.mts'

const execFileAsync = promisify(execFile)
const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-001-b')

type PauseExportItemApi = {
  id: string
  kind: 'video' | 'subtitle' | 'project'
  status: string
  fileName: string
  byteSize: number | null
  sha256: string | null
}

export type PauseExportApi = {
  id: string
  revision: number
  summary: {
    description: string
    frameCount: number
    durationSeconds: number
    pauseTrim?: {
      enabled: boolean
      appliedCutCount: number
      removedFrames: number
      outputFrameCount: number
    }
  }
  items: PauseExportItemApi[]
}

export type PauseWebServices = {
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  simulator: Mp003Simulator
  modelsSimulator: Mp005Simulator
  email: string
  password: string
  cookie: string
  workspaceId: string
  projectId: string
  sourceAssetId: string
  sourceVersionId: string
  imageAssetId: string
  imageVersionId: string
  sourceMp4: Buffer
  imagePng: Buffer
  close: () => Promise<void>
}

type PauseSeed = {
  email: string
  workspaceId: string
  projectId: string
  cookie: string
  source: UploadedAsset
  image: UploadedAsset
  sourceMp4: Buffer
  imagePng: Buffer
}

async function seedPauseProject(
  runtime: EditorRuntime,
  sourceMp4: Buffer,
  imagePng: Buffer,
): Promise<PauseSeed> {
  const email = 'web-cy-001-b-owner@example.test'
  const account = await createSessionAccount(runtime.api.base, email, 'CY-001-B 停顿剪辑用户')
  const workspaceId = await createWorkspace(runtime.api.base, email, 'CY-001-B 停顿剪辑空间')
  const namespace = await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
  assert.ok(runtime.modelsSimulator)
  const model = 'synthetic-speech-analysis-v1'
  const operation = 'speech.analyze'
  seedLProfile(runtime.modelsSimulator, namespace, {
    profileKey: 'analysis-default',
    modelId: model,
    purpose: operation,
    parameters: {},
  })
  await configureWebModelBudget(runtime.api.base, account, {
    workspaceId,
    workbench: 'cy',
    taskKind: 'speech',
    model,
    operation,
  })
  const project = await createProject(
    runtime.api.base,
    account.cookie,
    workspaceId,
    'cy',
    'CY-001-B 停顿剪辑工程',
  )
  const source = await uploadCyAsset(runtime.api.base, account.cookie, workspaceId, project.id, {
    bytes: sourceMp4,
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    name: '源口播视频',
    category: 'video',
    purpose: 'source',
  })
  const image = await uploadCyAsset(runtime.api.base, account.cookie, workspaceId, project.id, {
    bytes: imagePng,
    fileName: 'replacement.png',
    contentType: 'image/png',
    name: '首秒替换图',
    category: 'image',
    purpose: 'reference',
  })
  return {
    email,
    workspaceId,
    projectId: project.id,
    cookie: account.cookie,
    source,
    image,
    sourceMp4,
    imagePng,
  }
}

function pauseWebServicesOf(runtime: EditorRuntime, seed: PauseSeed): PauseWebServices {
  let closed = false
  assert.ok(runtime.modelsSimulator, '停顿剪辑测试需要启用本机 MP-005 语音模拟器')
  return {
    apiBase: runtime.api.base,
    webBase: runtime.web.base,
    platform: runtime.platform,
    simulator: runtime.simulator,
    modelsSimulator: runtime.modelsSimulator,
    email: seed.email,
    password: permissionPasswords.changed,
    cookie: seed.cookie,
    workspaceId: seed.workspaceId,
    projectId: seed.projectId,
    sourceAssetId: seed.source.assetId,
    sourceVersionId: seed.source.versionId,
    imageAssetId: seed.image.assetId,
    imageVersionId: seed.image.versionId,
    sourceMp4: seed.sourceMp4,
    imagePng: seed.imagePng,
    close: async () => {
      if (closed) return
      closed = true
      await closeParts(runtime)
    },
  }
}

export async function startPauseWebServices(): Promise<PauseWebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const media = await pauseTrimMedia()
  const proxyBytes = await generateProxyBytes({
    durationSeconds: 6,
    width: 404,
    height: 720,
    fps: 24,
  })
  const runtime = await startEditorRuntime({
    partSizeBytes: 1024 * 1024,
    batchLabel: 'cy001bweb',
    apiLabel: 'CY-001-B 停顿剪辑 API',
    models: true,
    extraEnv: { OPTISENSUS_EDITOR_PAUSE_WAIT_MS: '15000' },
  })
  try {
    const seed = await seedPauseProject(runtime, media.sourceMp4, media.sourceImage)
    configureFixtures(runtime.simulator, seed.source.versionId, proxyBytes, {
      width: 360,
      height: 640,
      fps: 30,
      durationMs: 6000,
    })
    return pauseWebServicesOf(runtime, seed)
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}

export async function pauseScreenshot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

function pauseEditorApiUrl(services: PauseWebServices, suffix = ''): string {
  return `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${services.projectId}/editor${suffix}`
}

export async function readPauseEditorState(services: PauseWebServices): Promise<{
  initialized: boolean
  currentRevision: number | null
  revisions: Record<string, unknown>[]
}> {
  const response = await fetch(pauseEditorApiUrl(services), {
    headers: { Accept: 'application/json', Cookie: services.cookie },
  })
  const text = await response.text()
  assert.equal(response.status, 200, `读取工程状态失败: ${text}`)
  const body = JSON.parse(text) as {
    editor: {
      initialized: boolean
      currentRevision: number | null
      revisions: Record<string, unknown>[]
    }
  }
  return body.editor
}

export async function readPauseExportApi(
  services: PauseWebServices,
  exportId: string,
): Promise<PauseExportApi> {
  const response = await fetch(pauseEditorApiUrl(services, `/exports/${exportId}`), {
    headers: { Accept: 'application/json', Cookie: services.cookie },
  })
  const text = await response.text()
  assert.equal(response.status, 200, `读取导出记录失败: ${text}`)
  return (JSON.parse(text) as { export: PauseExportApi }).export
}

export async function probePauseRenderedVideo(
  bytes: Buffer,
  expected: { width: number; height: number; frames: number; durationMin: number; durationMax: number },
): Promise<{ width: number; height: number; frames: number; duration: number }> {
  const dir = await mkdtemp(join(tmpdir(), 'cy001b-web-probe-'))
  try {
    const path = join(dir, 'rendered.mp4')
    await writeFile(path, bytes)
    const tools = resolveTools(undefined)
    const { stdout } = await execFileAsync(
      tools.ffprobePath,
      [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,codec_type,width,height,nb_frames:format=duration',
        '-of',
        'json',
        path,
      ],
      { timeout: 30000 },
    )
    const parsed = JSON.parse(stdout) as {
      streams: {
        codec_name?: string
        codec_type?: string
        width?: number
        height?: number
        nb_frames?: string
      }[]
      format?: { duration?: string }
    }
    const video = parsed.streams.find((stream) => stream.codec_type === 'video')
    const audio = parsed.streams.find((stream) => stream.codec_type === 'audio')
    assert.ok(video, '成片缺少视频流')
    assert.ok(audio, '成片缺少音轨')
    assert.equal(video.codec_name, 'h264')
    assert.equal(audio.codec_name, 'aac')
    assert.equal(video.width, expected.width)
    assert.equal(video.height, expected.height)
    assert.equal(Number(video.nb_frames), expected.frames)
    assert.equal(parsed.streams.filter((stream) => stream.codec_type === 'audio').length, 1)
    const duration = Number(parsed.format?.duration ?? 0)
    assert.ok(
      duration >= expected.durationMin && duration <= expected.durationMax,
      `成片时长异常: ${duration}`,
    )
    return { width: video.width!, height: video.height!, frames: Number(video.nb_frames), duration }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function readPauseProjectZip(zipBytes: Buffer): Promise<{
  manifest: Record<string, unknown>
  srt: string
  members: Map<string, Buffer>
}> {
  const members = readProjectZip(zipBytes)
  assert.ok(members.has('project/project.json'), '工程包缺少 project.json')
  assert.ok(members.has('project/captions.srt'), '工程包缺少 captions.srt')
  const manifestText = members.get('project/project.json')!.toString('utf8')
  const manifest = JSON.parse(manifestText) as Record<string, unknown>
  const srt = members.get('project/captions.srt')!.toString('utf8')
  return { manifest, srt, members }
}
