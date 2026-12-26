import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import type { Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import { syntheticVideo } from '../../../api/test/support/preview-http-flow.mts'
import { root } from './identity-fixtures.mts'
import {
  closeParts,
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
} from './permissions-web-api.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

const execFileAsync = promisify(execFile)
const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-005')

const REFERENCE_PROBE = {
  width: 1280,
  height: 720,
  codedWidth: 1280,
  codedHeight: 720,
  rotation: 0 as const,
  firstPts: 0,
  durationPts: 75,
  timeBaseNumerator: 1,
  timeBaseDenominator: 25,
  frameRateNumerator: 25,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: true,
  videoCodec: 'h264',
  audioCodec: 'aac',
  formatName: 'mp4',
}

type ReferenceVideo = UploadedAsset & { name: string; fileName: string }

export type ReferenceWebServices = {
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  email: string
  password: string
  cookie: string
  workspaceId: string
  projectId: string
  ownerNamespace: string
  profileKey: string
  videoA: ReferenceVideo
  videoB: ReferenceVideo
  frameShaA: string
  frameShaB: string
  frameSubmissions: () => number
  close: () => Promise<void>
}

export async function referenceScreenshot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

async function generateReferenceJpeg(color: string): Promise<Buffer> {
  const work = await mkdtemp(join(tmpdir(), 'cy005-frame-'))
  try {
    const output = join(work, 'frame.jpg')
    await execFileAsync(
      'ffmpeg',
      ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=640x360:d=1`, '-frames:v', '1', output],
      { timeout: 60000 },
    )
    return await readFile(output)
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function uploadReferenceVideo(
  runtime: EditorRuntime,
  input: {
    cookie: string
    workspaceId: string
    projectId: string
    fileName: string
    name: string
    seed: number
  },
): Promise<ReferenceVideo> {
  const uploaded = await uploadCyAsset(runtime.api.base, input.cookie, input.workspaceId, input.projectId, {
    bytes: syntheticVideo(input.seed, 72),
    fileName: input.fileName,
    contentType: 'video/mp4',
    name: input.name,
    category: 'video',
    purpose: 'source',
  })
  return { ...uploaded, name: input.name, fileName: input.fileName }
}

function configureFrameFixture(simulator: Mp003Simulator, versionId: string, bytes: Buffer): string {
  simulator.setProbe(versionId, REFERENCE_PROBE)
  simulator.setFrameFixture(versionId, { bytes, width: 640, height: 360 })
  return sha256Of(bytes)
}

const proposalModel = 'vendor-l-style-proposal-v1'

type SeedContext = {
  email: string
  cookie: string
  workspaceId: string
  projectId: string
  ownerNamespace: string
}

async function seedReferenceContext(runtime: EditorRuntime, vision = false): Promise<SeedContext> {
  const email = 'web-cy-005-owner@example.test'
  const account = await createSessionAccount(runtime.api.base, email, 'CY-005 参考片研究用户')
  const workspaceId = await createWorkspace(runtime.api.base, email, 'CY-005 参考片研究空间')
  const ownerNamespace = await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
  const project = await createProject(
    runtime.api.base,
    account.cookie,
    workspaceId,
    'cy',
    'CY-005 参考片研究项目',
  )
  await configureWebModelBudget(runtime.api.base, account, {
    workbench: 'cy',
    workspaceId,
    model: vision ? 'cy-vision-offline' : proposalModel,
    operation: vision ? 'text.generate' : 'style.propose',
  })
  return { email, cookie: account.cookie, workspaceId, projectId: project.id, ownerNamespace }
}

function frameRequestCount(runtime: EditorRuntime): number {
  return runtime.simulator.requests.filter(
    (entry) => entry.method === 'POST' && entry.path === '/v2/media/frame-jobs',
  ).length
}

function servicesOf(
  runtime: EditorRuntime,
  context: SeedContext,
  extra: {
    videoA: ReferenceVideo
    videoB: ReferenceVideo
    frameShaA: string
    frameShaB: string
  },
): ReferenceWebServices {
  let closed = false
  return {
    apiBase: runtime.api.base,
    webBase: runtime.web.base,
    platform: runtime.platform,
    email: context.email,
    password: permissionPasswords.changed,
    cookie: context.cookie,
    workspaceId: context.workspaceId,
    projectId: context.projectId,
    ownerNamespace: context.ownerNamespace,
    profileKey: 'style-default',
    ...extra,
    frameSubmissions: () => frameRequestCount(runtime),
    close: async () => {
      if (closed) return
      closed = true
      await closeParts(runtime)
    },
  }
}

export async function startReferenceWebServices(visionUrl?: string): Promise<ReferenceWebServices> {
  const runtime = await startEditorRuntime({
    readGrantTtlSeconds: 600,
    apiLabel: 'CY-005 参考片研究 API',
    batchLabel: 'cy005web',
    models: !visionUrl,
    ...(visionUrl ? { extraRoutes: [{ prefix: '/v1/models/', target: visionUrl }] } : {}),
  })
  try {
    const context = await seedReferenceContext(runtime, Boolean(visionUrl))
    if (!visionUrl) {
      assert.ok(runtime.modelsSimulator, '参考片浏览器测试需启用 MP-005 模型模拟器')
      seedLProfile(runtime.modelsSimulator, context.ownerNamespace, {
        profileKey: 'style-default',
        modelId: proposalModel,
        purpose: 'style.propose',
        parameters: { tone: { type: 'string', default: 'clean', minLength: 1, maxLength: 20 } },
        capabilities: ['style.propose'],
      })
    }
    const videoA = await uploadReferenceVideo(runtime, {
      cookie: context.cookie,
      workspaceId: context.workspaceId,
      projectId: context.projectId,
      fileName: 'reference-a.mp4',
      name: '合成参考片 A',
      seed: 11,
    })
    const videoB = await uploadReferenceVideo(runtime, {
      cookie: context.cookie,
      workspaceId: context.workspaceId,
      projectId: context.projectId,
      fileName: 'reference-b.mp4',
      name: '合成参考片 B',
      seed: 22,
    })
    const frameShaA = configureFrameFixture(
      runtime.simulator,
      videoA.versionId,
      await generateReferenceJpeg('0x334155'),
    )
    const frameShaB = configureFrameFixture(
      runtime.simulator,
      videoB.versionId,
      await generateReferenceJpeg('0xC2410C'),
    )
    return servicesOf(runtime, context, { videoA, videoB, frameShaA, frameShaB })
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}
