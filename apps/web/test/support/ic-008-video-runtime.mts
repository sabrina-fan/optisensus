import { readFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import {
  connectGeneratedClient,
  type ConnectedBusinessClient,
} from '../../../../infrastructure/database/src/index.mts'
import {
  countProjectAssets,
  readGeneratedAsset,
  readGeneratedVersionLink,
  seedLAsset,
  updateLAssetMetadata,
} from '../../../../infrastructure/database/support/mp-005-assets.mts'
import { seedDirectVideo } from '../../../api/test/support/qa-icsv-workflow.mts'
import { seedLProfile, seedLProfiles } from '../../../api/test/support/mp-005-l-fixtures.mts'
import type { Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import { root } from './identity-fixtures.mts'
import { startWebServices, type WebServices } from './identity-web-services.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  type SessionAccount,
} from './permissions-web-api.mts'
import { blockExternal } from './identity-web-support.mts'

export const IC008_OWNER_EMAIL = 'web-ic-008-owner@example.test'
export const IC008_VIEWER_EMAIL = 'web-ic-008-viewer@example.test'
const IC008_EVIDENCE_DIR = resolve(
  root,
  process.env.IC008_SCREENSHOT_DIR ?? '.scratch/delivery/evidence/ic-008',
)
const IC008_CUTS_PATH = resolve(root, 'apps/web/public/ic-013/fixtures/cuts.mp4')

export const IC008_MODELS = {
  full: 'video-ic',
  limited: 'video-limited',
  async: 'video-async',
  fail: 'video-fail',
} as const

const VIDEO_MODEL_IDS = {
  full: 'vendor-l-video-ic-v1',
  async: 'vendor-l-video-async-v1',
  fail: 'vendor-l-video-generation-text-v1',
} as const

export const IC008_ASSETS = {
  grid: {
    assetId: 'asset_ic_grid',
    versionId: 'pv_ic_grid',
    name: 'grid.png 合成首帧',
    category: 'image',
    contentType: 'image/png',
    fileName: 'grid.png',
    digest: '1'.repeat(64),
  },
  tail: {
    assetId: 'asset_ic_tail',
    versionId: 'pv_ic_tail',
    name: 'tail.png 合成尾帧',
    category: 'image',
    contentType: 'image/jpeg',
    fileName: 'tail.png',
    digest: '2'.repeat(64),
  },
  cuts: {
    assetId: 'asset_ic_cuts',
    versionId: 'pv_ic_cuts',
    name: 'cuts.mp4 合成参考视频',
    category: 'video',
    contentType: 'video/mp4',
    fileName: 'cuts.mp4',
    digest: '3'.repeat(64),
  },
  voice: {
    assetId: 'asset_ic_voice',
    versionId: 'pv_ic_voice',
    name: 'voice.wav 合成参考音频',
    category: 'audio',
    contentType: 'audio/wav',
    fileName: 'voice.wav',
    digest: '4'.repeat(64),
  },
} as const

export type VideoRuntime = {
  readonly services: WebServices
  readonly workspaceId: string
  readonly projectId: string
  readonly namespace: string
  readonly ownerEmail: string
  readonly viewerEmail: string
  readonly owner: SessionAccount
  readonly viewer: SessionAccount
  readonly assets: ConnectedBusinessClient
  readonly cutsBytes: Buffer
  close: () => Promise<void>
}

const VIDEO_PARAMS = {
  prompt: { type: 'string' as const, required: true, minLength: 1, maxLength: 400 },
  negativePrompt: { type: 'string' as const, required: false, maxLength: 400 },
  duration: { type: 'enum' as const, required: false, enum: ['6', '10'], default: '6' },
  aspectRatio: { type: 'enum' as const, required: false, enum: ['16:9', '9:16'], default: '16:9' },
  generateAudio: { type: 'boolean' as const, required: false, default: false },
}

const FULL_ROLES = ['reference', 'first_frame', 'last_frame', 'video_reference', 'audio_reference'] as const
const FULL_GENERATION = {
  kinds: ['video' as const],
  resolutions: [],
  aspectRatios: ['16:9', '9:16'],
  maxCount: 2,
  referenceRoles: [...FULL_ROLES],
  maxReferences: 4,
  workflows: [],
}
const FULL_CAPABILITIES = [
  'generation.video',
  ...FULL_ROLES.map((role) => `generation.role.${role}`),
  'generation.max_references.4',
  'generation.max_count.2',
]

function seedIc008Profiles(simulator: Mp005Simulator, namespace: string): void {
  seedLProfiles(simulator, namespace)
  seedLProfile(simulator, namespace, {
    profileKey: IC008_MODELS.full,
    modelId: VIDEO_MODEL_IDS.full,
    purpose: 'media.generate',
    capabilities: FULL_CAPABILITIES,
    parameters: VIDEO_PARAMS,
    generation: FULL_GENERATION,
  })
  seedLProfile(simulator, namespace, {
    profileKey: IC008_MODELS.limited,
    modelId: 'vendor-l-video-limited-v1',
    purpose: 'media.generate',
    capabilities: [
      'generation.video',
      'generation.role.first_frame',
      'generation.max_references.1',
      'generation.max_count.1',
    ],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 400 },
      aspectRatio: { type: 'enum', required: false, enum: ['16:9'], default: '16:9' },
    },
    generation: {
      kinds: ['video'],
      resolutions: [],
      aspectRatios: ['16:9'],
      maxCount: 1,
      referenceRoles: ['first_frame'],
      maxReferences: 1,
      workflows: [],
    },
  })
  seedLProfile(simulator, namespace, {
    profileKey: IC008_MODELS.async,
    modelId: VIDEO_MODEL_IDS.async,
    purpose: 'media.generate',
    capabilities: FULL_CAPABILITIES,
    parameters: VIDEO_PARAMS,
    generation: FULL_GENERATION,
  })
  seedLProfile(simulator, namespace, {
    profileKey: IC008_MODELS.fail,
    modelId: VIDEO_MODEL_IDS.fail,
    purpose: 'media.generate',
    capabilities: FULL_CAPABILITIES,
    parameters: VIDEO_PARAMS,
    generation: FULL_GENERATION,
  })
}

type VideoSeedTarget = {
  readonly assets: ConnectedBusinessClient
  readonly workspaceId: string
  readonly namespace: string
  readonly projectId: string
}

async function seedVideoAssets(target: VideoSeedTarget): Promise<void> {
  const base = {
    workspaceId: target.workspaceId,
    ownerNamespace: target.namespace,
    projectId: target.projectId,
  }
  for (const asset of Object.values(IC008_ASSETS)) {
    await seedLAsset(target.assets, {
      ...base,
      assetId: asset.assetId,
      versionId: asset.versionId,
      digest: asset.digest,
      contentType: asset.contentType,
    })
    await updateLAssetMetadata(target.assets, {
      assetId: asset.assetId,
      name: asset.name,
      category: asset.category,
      fileName: asset.fileName,
      contentType: asset.contentType,
    })
  }
}

async function prepareVideoModels(
  services: WebServices,
  namespace: string,
  owner: SessionAccount,
  workspaceId: string,
  workbench: 'ic' | 'cy' = 'ic',
): Promise<void> {
  seedIc008Profiles(services.modelSimulator, namespace)
  const direct = ['seedance', 'happywan'] as const
  for (const provider of direct) seedDirectVideo(services.modelSimulator, namespace, provider)
  const models = [
    ...Object.values(VIDEO_MODEL_IDS).map((model) => ({ model, operation: 'media.generate' })),
    ...direct.map((provider) => ({ model: 'synthetic-' + provider, operation: 'video.generate' })),
  ]
  for (const { model, operation } of models) {
    await configureWebModelBudget(services.apiBase, owner, {
      workspaceId,
      workbench,
      operation,
      model,
      limitAmountCny: { currency: 'CNY', amount: '1.000000' },
      terms: [
        {
          unit: 'provider_fee_micros',
          estimateAmount: 100,
          estimateAmountCny: { currency: 'CNY', amount: '0.000100' },
        },
        { unit: 'compute_ms', estimateAmount: 50 },
      ],
    })
  }
}

export async function setupVideoRuntime(apiEnv: Record<string, string> = {}): Promise<VideoRuntime> {
  const services = await pricedServices(apiEnv)
  let assets: ConnectedBusinessClient | undefined
  try {
    const owner = await createSessionAccount(services.apiBase, IC008_OWNER_EMAIL, '合成 IC-008 视频验收用户')
    const viewer = await createSessionAccount(
      services.apiBase,
      IC008_VIEWER_EMAIL,
      '合成 IC-008 只读验收成员',
    )
    const workspaceId = await createWorkspace(services.apiBase, IC008_OWNER_EMAIL, 'IC-008 视频验收空间')
    const namespace = await grantEntitlement(services.apiBase, owner.cookie, workspaceId, 'ic')
    const project = await createProject(
      services.apiBase,
      owner.cookie,
      workspaceId,
      'ic',
      'IC-008 合成视频项目',
    )
    const invitationId = await inviteMember(
      services.apiBase,
      owner.cookie,
      workspaceId,
      IC008_VIEWER_EMAIL,
      'viewer',
    )
    await acceptInvitation(services.apiBase, viewer.cookie, invitationId)
    await prepareVideoModels(services, namespace, owner, workspaceId)
    assets = await connectGeneratedClient('business', services.assetsDatabaseUrl)
    const base = {
      services,
      workspaceId,
      projectId: project.id,
      namespace,
      ownerEmail: IC008_OWNER_EMAIL,
      viewerEmail: IC008_VIEWER_EMAIL,
      owner,
      viewer,
      assets,
    }
    await seedVideoAssets(base)
    const cutsBytes = await readFile(IC008_CUTS_PATH)
    let closed = false
    return {
      ...base,
      cutsBytes,
      close: async () => {
        if (closed) return
        closed = true
        await assets?.$disconnect().catch(() => undefined)
        await services.close()
      },
    }
  } catch (error) {
    await assets?.$disconnect().catch(() => undefined)
    await services.close().catch(() => undefined)
    throw error
  }
}

export async function captureIc008Screenshot(page: Page, name: string): Promise<void> {
  await mkdir(IC008_EVIDENCE_DIR, { recursive: true })
  await page.screenshot({ path: resolve(IC008_EVIDENCE_DIR, name), fullPage: true })
}

export async function blockLocal(page: Page, runtime: VideoRuntime): Promise<void> {
  await blockExternal(page, runtime.services.webBase, runtime.services.blocked, [
    runtime.services.platformUrl,
    runtime.services.assets.url,
  ])
}

function videoPageUrl(runtime: VideoRuntime): string {
  return (
    `${runtime.services.webBase}/workbench/ic/projects/` +
    `${encodeURIComponent(runtime.projectId)}/video?workspaceId=${encodeURIComponent(runtime.workspaceId)}`
  )
}

export async function gotoVideoPage(page: Page, runtime: VideoRuntime, canWrite = true): Promise<void> {
  await page.goto(videoPageUrl(runtime), { waitUntil: 'networkidle' })
  const container = page.getByTestId('video-page')
  await expect(container).toBeVisible({ timeout: 15_000 })
  await expect(container).toHaveAttribute('data-workspace-id', runtime.workspaceId)
  await expect(container).toHaveAttribute('data-project-id', runtime.projectId)
  await expect(container).toHaveAttribute('data-can-write', String(canWrite))
  await expect(page.getByTestId('video-model-panel')).toBeVisible()
  await expect(page.getByTestId('video-loading')).toHaveCount(0)
}

export function submitInvocationsOf(simulator: Mp005Simulator, since = 0) {
  return simulator.operations.slice(since).filter((operation) => operation.kind === 'submit')
}

export function holdRequestsOf(simulator: Mp005Simulator, since = 0) {
  return simulator.requests
    .slice(since)
    .filter((record) => record.method === 'POST' && /\/v1\/storage\/assets\/[^/]+\/holds$/u.test(record.path))
}

export function modelSubmitRequests(page: Page): string[] {
  const URLs: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (request.method() === 'POST' && /\/models\/generate(?:\/preflight)?$/u.test(new URL(url).pathname)) {
      URLs.push(new URL(url).pathname)
    }
  })
  return URLs
}

export function projectAssetCount(runtime: VideoRuntime): Promise<number> {
  return countProjectAssets(runtime.assets, runtime.projectId)
}

export function readArchivedAsset(runtime: VideoRuntime, assetId: string) {
  return readGeneratedAsset(runtime.assets, assetId)
}

export function readArchivedVersionLink(runtime: VideoRuntime, platformVersionId: string) {
  return readGeneratedVersionLink(runtime.assets, platformVersionId)
}

async function pricedServices(apiEnv: Record<string, string>) {
  const amount = { currency: 'CNY' as const, amount: '0.000080' }
  const services = await startWebServices({ holdsToModelSimulator: true, modelUsage: true, apiEnv })
  for (const profileKey of [
    IC008_MODELS.full,
    IC008_MODELS.async,
    IC008_MODELS.fail,
    'seedance',
    'happywan',
  ]) {
    services.modelSimulator.setModelCost({
      profileKey,
      priceVersion: 'test-video-price-v1',
      estimatedCny: amount,
      calculatedCny: amount,
      chargedCny: amount,
    })
  }
  return services
}

export async function prepareCyProject({ services, workspaceId, owner }: VideoRuntime) {
  const ns = await grantEntitlement(services.apiBase, owner.cookie, workspaceId, 'cy')
  const project = await createProject(services.apiBase, owner.cookie, workspaceId, 'cy', '合成 CY 视频项目')
  await prepareVideoModels(services, ns, owner, workspaceId, 'cy')
  return project.id
}
