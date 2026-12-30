import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import {
  connectGeneratedClient,
  provisionTestSpace,
  RUNTIME_ENV_KEYS,
  type ConnectedBusinessClient,
} from '../../../../infrastructure/database/src/index.mts'
import { countProjectAssets, seedLAsset } from '../../../../infrastructure/database/support/mp-005-assets.mts'
import { seedLProfile, type LProfileSeed } from '../../../api/test/support/mp-005-l-fixtures.mts'
import type { SimGenerationConfig } from '../../../api/test/support/mp-005-simulator-types.mts'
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

export const IC007_EMAIL = 'web-ic-007-owner@example.test'
export const IC007_VIEWER_EMAIL = 'web-ic-007-viewer@example.test'
const IC007_EVIDENCE_DIR =
  process.env.IC007_SCREENSHOT_DIR ?? resolve(root, '.scratch/delivery/evidence/ic-007')

export const IC007_PROFILES = {
  standard: 'ic-image',
  async: 'ic-image-async',
  short: 'ic-image-short',
  asyncShort: 'ic-image-async-short',
  failing: 'ic-image-fail',
  recover: 'ic-image-recover',
  noPrompt: 'ic-image-noprompt',
} as const

export const IC007_REFS = {
  a: { assetId: 'ast_ic_ref_a', versionId: 'pv_ic_ref_a', digest: '1'.repeat(64) },
  b: { assetId: 'ast_ic_ref_b', versionId: 'pv_ic_ref_b', digest: '2'.repeat(64) },
  foreign: { assetId: 'ast_ic_foreign', versionId: 'pv_ic_foreign', digest: '9'.repeat(64) },
} as const

export type ImageCreationRuntime = {
  readonly services: WebServices
  readonly workspaceId: string
  readonly projectId: string
  readonly otherProjectId: string
  readonly namespace: string
  readonly owner: SessionAccount
  readonly viewer: SessionAccount
  readonly assetsDb: ConnectedBusinessClient
  close: () => Promise<void>
}

type OwnerSeed = {
  owner: SessionAccount
  workspaceId: string
  namespace: string
  projectId: string
  otherProjectId: string
  viewer: SessionAccount
}

const PROMPT_PARAMETERS = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
} as const

const GENERATION_CONFIG: SimGenerationConfig = {
  kinds: ['image'],
  resolutions: [],
  aspectRatios: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9'],
  maxCount: 10,
  referenceRoles: ['reference'],
  maxReferences: 8,
  workflows: [],
}

const PROFILE_MODELS: readonly (readonly [string, string, boolean])[] = [
  [IC007_PROFILES.standard, 'vendor-l-ic-image-v1', true],
  [IC007_PROFILES.async, 'vendor-l-ic-image-async-v1', true],
  [IC007_PROFILES.short, 'vendor-l-ic-image-generation-short-v1', true],
  [IC007_PROFILES.asyncShort, 'vendor-l-ic-image-async-generation-short-v1', true],
  [IC007_PROFILES.failing, 'vendor-l-ic-image-generation-text-v1', true],
  [IC007_PROFILES.recover, 'vendor-l-ic-image-generation-text-v1', true],
  [IC007_PROFILES.noPrompt, 'vendor-l-ic-image-noprompt-v1', false],
]

function profileSeed(profileKey: string, modelId: string, withPrompt: boolean): LProfileSeed {
  return {
    profileKey,
    modelId,
    purpose: 'media.generate',
    capabilities: ['generation.image'],
    parameters: withPrompt ? PROMPT_PARAMETERS : {},
    generation: GENERATION_CONFIG,
  }
}

function seedImageProfiles(services: WebServices, namespace: string): void {
  for (const [profileKey, modelId, withPrompt] of PROFILE_MODELS) {
    seedLProfile(services.modelSimulator, namespace, profileSeed(profileKey, modelId, withPrompt))
  }
}

async function createOwnerSeed(apiBase: string): Promise<OwnerSeed> {
  const owner = await createSessionAccount(apiBase, IC007_EMAIL, '合成 IC-007 图片创作用户')
  const workspaceId = await createWorkspace(apiBase, IC007_EMAIL, 'IC-007 图片创作空间')
  const namespace = await grantEntitlement(apiBase, owner.cookie, workspaceId, 'ic')
  const project = await createProject(apiBase, owner.cookie, workspaceId, 'ic', 'IC-007 主项目')
  const other = await createProject(apiBase, owner.cookie, workspaceId, 'ic', 'IC-007 外部项目')
  const viewer = await createSessionAccount(apiBase, IC007_VIEWER_EMAIL, '合成 IC-007 只读成员')
  const invitationId = await inviteMember(apiBase, owner.cookie, workspaceId, IC007_VIEWER_EMAIL, 'viewer')
  await acceptInvitation(apiBase, viewer.cookie, invitationId)
  return {
    owner,
    workspaceId,
    namespace,
    projectId: project.id,
    otherProjectId: other.id,
    viewer,
  }
}

async function seedImageAssets(db: ConnectedBusinessClient, seed: OwnerSeed): Promise<void> {
  const base = { workspaceId: seed.workspaceId, ownerNamespace: seed.namespace }
  await seedLAsset(db, {
    ...base,
    projectId: seed.projectId,
    assetId: IC007_REFS.a.assetId,
    versionId: IC007_REFS.a.versionId,
    digest: IC007_REFS.a.digest,
    contentType: 'image/png',
  })
  await seedLAsset(db, {
    ...base,
    projectId: seed.projectId,
    assetId: IC007_REFS.b.assetId,
    versionId: IC007_REFS.b.versionId,
    digest: IC007_REFS.b.digest,
    contentType: 'image/jpeg',
  })
  await seedLAsset(db, {
    ...base,
    projectId: seed.otherProjectId,
    assetId: IC007_REFS.foreign.assetId,
    versionId: IC007_REFS.foreign.versionId,
    digest: IC007_REFS.foreign.digest,
    contentType: 'image/png',
  })
}

async function cleanupRuntime(
  db: ConnectedBusinessClient | undefined,
  services: WebServices | undefined,
): Promise<void> {
  await db?.$disconnect().catch(() => undefined)
  await services?.close().catch(() => undefined)
}

export async function setupImageCreationRuntime(modelUsage = false): Promise<ImageCreationRuntime> {
  let services: WebServices | undefined
  let assetsDb: ConnectedBusinessClient | undefined
  try {
    const apiEnv: Record<string, string | undefined> = {}
    services = await startWebServices(
      { modelUsage, apiEnv },
      {
        async provision(options) {
          const space = await provisionTestSpace(options)
          const key = RUNTIME_ENV_KEYS.workflows
          apiEnv[key] = space.runtimeEnv[key]
          return space
        },
      },
    )
    const seed = await createOwnerSeed(services.apiBase)
    seedImageProfiles(services, seed.namespace)
    const models = new Set(PROFILE_MODELS.filter(([, , withPrompt]) => withPrompt).map(([, model]) => model))
    for (const model of models) {
      await configureWebModelBudget(services.apiBase, seed.owner, {
        workspaceId: seed.workspaceId,
        workbench: 'ic',
        operation: 'media.generate',
        model,
      })
    }
    assetsDb = await connectGeneratedClient('business', services.assetsDatabaseUrl)
    await seedImageAssets(assetsDb, seed)
    return {
      services,
      workspaceId: seed.workspaceId,
      projectId: seed.projectId,
      otherProjectId: seed.otherProjectId,
      namespace: seed.namespace,
      owner: seed.owner,
      viewer: seed.viewer,
      assetsDb,
      close: async () => cleanupRuntime(assetsDb, services),
    }
  } catch (error) {
    await cleanupRuntime(assetsDb, services)
    throw error
  }
}

export async function captureImageScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(IC007_EVIDENCE_DIR, { recursive: true })
  await page.screenshot({ path: resolve(IC007_EVIDENCE_DIR, name), fullPage: true })
}

export async function projectAssetCount(runtime: ImageCreationRuntime): Promise<number> {
  const count = await countProjectAssets(runtime.assetsDb, runtime.projectId)
  assert.ok(Number.isSafeInteger(count))
  return count
}
