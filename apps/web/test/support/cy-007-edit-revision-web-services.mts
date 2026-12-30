import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { seedCompletedFrameJob } from '../../../api/test/support/edit-revision-frame-seed.mts'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import {
  chromiumPathForTests,
  ffmpegPathForTests,
  ffprobePathForTests,
} from '../../../api/test/support/hypit-fixtures.mts'
import {
  animationsUrl,
  animationTemplateSnapshot,
  createExternalTemplate,
} from './animation-web-services.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import { root } from './identity-fixtures.mts'
import { closeParts, startEditorRuntime, uploadCyAsset, type EditorRuntime } from './editor-web-infra.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

export { chromiumPathForTests }
const editRevisionScreenshotDir = resolve(root, '.scratch/delivery/evidence/cy-007')

export type EditRevisionWebServices = {
  simulator: EditorRuntime['simulator']
  apiBase: string
  webBase: string
  platformOrigin: string
  email: string
  password: string
  workspaceId: string
  projectId: string
  editId: string
  frameJobId: string
  replacementPngPath: string
  close: () => Promise<void>
}

export async function apiJson(
  url: string,
  cookie: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  body?: unknown,
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      Cookie: cookie,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  assert.ok(response.ok, `请求失败 ${response.status} ${url}: ${text}`)
  return JSON.parse(text) as Record<string, unknown>
}

export async function editRevisionScreenshot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(editRevisionScreenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(editRevisionScreenshotDir, name), fullPage: true })
}

export async function createApprovedEditFlow(
  {
    apiBase,
    cookie,
    workspaceId,
    projectId,
  }: { apiBase: string; cookie: string; workspaceId: string; projectId: string },
  snapshotId: string,
  layoutOnly: boolean,
  sampleOnly: boolean,
): Promise<string> {
  const refBase = `${apiBase}/v1/workbench/workspaces/${workspaceId}/workbenches/cy/projects/${projectId}/reference-proposals`
  const propRes = await apiJson(`${refBase}/layout-proposals`, cookie, 'POST', {
    layoutKey: 'index-board',
    requestKey: 'cy007-web-layout-' + snapshotId,
  })
  const proposalId = String((propRes.proposal as { proposalId: string }).proposalId)
  await apiJson(`${refBase}/proposals/${proposalId}/activate`, cookie, 'POST', {})
  const editsBase = `${apiBase}/v1/workbench/workspaces/${workspaceId}/workbenches/cy/projects/${projectId}/edits`
  const createdFlow = await apiJson(editsBase, cookie, 'POST', {
    animationSnapshotId: snapshotId,
    proposalId,
  })
  const editId = String((createdFlow.edit as { editId: string }).editId)
  if (layoutOnly) return editId
  const shots = await apiJson(`${editsBase}/${editId}/approvals`, cookie, 'POST', {
    stage: 'screenshots',
    version: 1,
    slot: 'B',
  })
  if (sampleOnly) return editId
  await apiJson(`${editsBase}/${editId}/approvals`, cookie, 'POST', {
    stage: 'sample',
    version: Number((shots.edit as { version: number }).version),
  })
  return editId
}

async function prepareReplacementPng(): Promise<{ imageBytes: Buffer; replacementPngPath: string }> {
  const imageBytes = await readFile(resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png'))
  const replacementPngPath = join(tmpdir(), `cy007-replace-${randomUUID()}.png`)
  await writeFile(replacementPngPath, Buffer.concat([Buffer.from(imageBytes), Buffer.from('cy007-r2')]))
  return { imageBytes, replacementPngPath }
}

async function seedImage(
  runtime: EditorRuntime,
  account: { cookie: string },
  workspaceId: string,
  projectId: string,
  imageBytes: Buffer,
) {
  const asset = await uploadCyAsset(runtime.api.base, account.cookie, workspaceId, projectId, {
    bytes: imageBytes,
    fileName: 'initial-v1.png',
    contentType: 'image/png',
    name: '初始合成素材',
    category: 'image',
    purpose: 'reference',
  })
  return asset
}

function seedRevisionModel(runtime: EditorRuntime, ownerNamespace: string) {
  assert.ok(runtime.modelsSimulator)
  const model = 'vendor-recipe-patch-v1'
  const operation = 'recipe.patch'
  seedLProfile(runtime.modelsSimulator, ownerNamespace, {
    profileKey: 'recipe-patch-default',
    modelId: model,
    purpose: operation,
    parameters: {},
    capabilities: [operation],
  })
  return { model, operation }
}
async function seedFlowAndAssets(
  runtime: EditorRuntime,
  account: { cookie: string; userId: string },
  {
    workspaceId,
    ownerNamespace,
    projectId,
    layoutOnly,
    sampleOnly,
  }: {
    workspaceId: string
    ownerNamespace: string
    projectId: string
    layoutOnly: boolean
    sampleOnly: boolean
  },
) {
  const { model, operation } = seedRevisionModel(runtime, ownerNamespace)
  const { imageBytes, replacementPngPath } = await prepareReplacementPng()
  const asset = await seedImage(runtime, account, workspaceId, projectId, imageBytes)
  const target = { apiBase: runtime.api.base, cookie: account.cookie, workspaceId, projectId }
  const template = await createExternalTemplate(target, {
    name: '改片模板 v1',
    snapshot: animationTemplateSnapshot('改片初始标题'),
  })
  const snapRes = await apiJson(animationsUrl(target, projectId, '/snapshots'), account.cookie, 'POST', {
    template: { templateId: template.templateId, version: template.version },
    asset: { assetId: asset.assetId, versionId: asset.versionId },
    output: { width: 160, height: 90, fps: 2, frames: 20 },
  })
  const editId = await createApprovedEditFlow(
    target,
    String((snapRes.snapshot as { snapshotId: string }).snapshotId),
    layoutOnly,
    sampleOnly,
  )
  const frameJobId = await seedCompletedFrameJob(runtime.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!, {
    workspaceId,
    ownerNamespace,
    projectId,
    userId: account.userId,
    assetId: 'ast-web-video-seed',
    versionId: 'video-hist-v1',
    fileName: 'hist-v1.mp4',
    marker: 'HIST-V1',
    mappingVersion: 'hist-mapping-v1',
    intentPrefix: 'web-seed-fj',
  })
  // 历史截图来自启用模型预算之前。新改片从此处开始走正式计价。
  await configureWebModelBudget(runtime.api.base, account, { workspaceId, workbench: 'cy', model, operation })
  return {
    editId,
    frameJobId,
    replacementPngPath,
    target,
    template,
    asset: { assetId: asset.assetId, versionId: asset.versionId },
  }
}

async function startRevisionRuntime() {
  const runtime: EditorRuntime = await startEditorRuntime({
    readGrantTtlSeconds: 600,
    apiLabel: 'CY-007 批注改片 API',
    batchLabel: 'cy007web',
    models: true,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  return runtime
}

type SampleCheck = (seed: Awaited<ReturnType<typeof seedFlowAndAssets>>) => Promise<void>
export async function startEditRevisionWebServices(
  selectModel = false,
  layoutOnly = false,
  sampleCheck?: SampleCheck,
): Promise<EditRevisionWebServices> {
  await mkdir(editRevisionScreenshotDir, { recursive: true })
  const runtime = await startRevisionRuntime()
  try {
    const email = 'web-cy-007-owner@example.test'
    const account = await createSessionAccount(runtime.api.base, email, 'CY-007 批注改片用户')
    const workspaceId = await createWorkspace(runtime.api.base, email, 'CY-007 批注改片空间')
    const ownerNamespace = await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
    const project = await createProject(
      runtime.api.base,
      account.cookie,
      workspaceId,
      'cy',
      'CY-007 批注改片项目',
    )
    const seeded = await seedFlowAndAssets(runtime, account, {
      workspaceId,
      ownerNamespace,
      projectId: project.id,
      layoutOnly,
      sampleOnly: Boolean(sampleCheck),
    })
    await sampleCheck?.(seeded)
    if (layoutOnly) await frameBudget(runtime, account, workspaceId)
    if (selectModel) await selectPatchModel(runtime, ownerNamespace, workspaceId, account.cookie)
    let closed = false
    return {
      apiBase: runtime.api.base,
      webBase: runtime.web.base,
      simulator: runtime.simulator,
      platformOrigin: new URL(runtime.platform.url).origin,
      email,
      password: permissionPasswords.changed,
      workspaceId,
      projectId: project.id,
      editId: seeded.editId,
      frameJobId: seeded.frameJobId,
      replacementPngPath: seeded.replacementPngPath,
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

async function selectPatchModel(
  runtime: EditorRuntime,
  ownerNamespace: string,
  workspaceId: string,
  cookie: string,
) {
  const simulator = runtime.modelsSimulator!
  const profileKey = 'recipe-patch-selected'
  seedLProfile(simulator, ownerNamespace, {
    profileKey,
    modelId: 'vendor-recipe-patch-v1',
    purpose: 'recipe.patch',
    provider: 'bailian',
    credentialAlias: 'cy-patch-vision',
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: { reasoning_effort: { type: 'enum', enum: ['low', 'xhigh'] } },
  })
  simulator.publish(ownerNamespace, profileKey, {})
  await apiJson(
    `${runtime.api.base}/v1/workbench/workspaces/${workspaceId}/workbenches/cy/models/selections/recipe.patch`,
    cookie,
    'PUT',
    { profileKey, defaultParameters: { reasoning_effort: 'xhigh' } },
  )
}

async function frameBudget(
  runtime: EditorRuntime,
  account: { cookie: string; userId: string },
  workspaceId: string,
) {
  await configureWebModelBudget(runtime.api.base, account, {
    workspaceId,
    workbench: 'cy',
    operation: 'media.frame',
    model: 'frame-model-studio',
    taskKind: 'clip_frame',
  })
}
