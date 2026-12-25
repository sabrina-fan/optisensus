import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import {
  chromiumPathForTests,
  ffmpegPathForTests,
  ffprobePathForTests,
} from '../../../api/test/support/hypit-fixtures.mts'
import {
  animationsUrl,
  createExternalTemplate,
  animationTemplateSnapshot,
} from './animation-web-services.mts'
import { root } from './identity-fixtures.mts'
import { closeParts, startEditorRuntime, uploadCyAsset, type EditorRuntime } from './editor-web-infra.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

export const editApprovalScreenshotDir = resolve(root, '.scratch/delivery/evidence/cy-006')

export type EditApprovalWebServices = {
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  email: string
  password: string
  cookie: string
  userId: string
  workspaceId: string
  projectId: string
  snapshotId: string
  secondSnapshotId: string
  proposalId: string
  close: () => Promise<void>
}

type ApiResult = { status: number; body: Record<string, unknown>; text: string }

async function apiCall(
  services: Pick<EditApprovalWebServices, 'apiBase' | 'cookie'>,
  url: string,
  method: 'GET' | 'POST',
  body?: unknown,
): Promise<ApiResult> {
  const response = await fetch(url, {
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

async function createSnapshot(
  services: Pick<EditApprovalWebServices, 'apiBase' | 'cookie' | 'workspaceId' | 'projectId'>,
  template: { templateId: string; version: number },
  asset: { assetId: string; versionId: string },
  output: { width: number; height: number; fps: number; frames: number },
): Promise<string> {
  const target = {
    apiBase: services.apiBase,
    cookie: services.cookie,
    workspaceId: services.workspaceId,
  }
  const result = await apiCall(services, animationsUrl(target, services.projectId, '/snapshots'), 'POST', {
    template: { templateId: template.templateId, version: template.version },
    asset: { assetId: asset.assetId, versionId: asset.versionId },
    output,
  })
  assert.equal(result.status, 201, `创建动画快照失败: ${result.text}`)
  const snapshot = result.body.snapshot as { snapshotId?: string } | undefined
  assert.ok(snapshot?.snapshotId, `动画快照响应异常: ${result.text}`)
  return snapshot.snapshotId
}

async function createLayoutProposal(
  services: Pick<EditApprovalWebServices, 'apiBase' | 'cookie' | 'workspaceId' | 'projectId'>,
): Promise<string> {
  const base = `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${services.projectId}/reference-proposals`
  const created = await apiCall(services, `${base}/layout-proposals`, 'POST', {
    layoutKey: 'index-board',
    requestKey: 'cy006-browser-layout',
  })
  assert.equal(created.status, 201, `创建排版提案失败: ${created.text}`)
  const proposal = created.body.proposal as { proposalId?: string } | undefined
  assert.ok(proposal?.proposalId, `排版提案响应异常: ${created.text}`)
  const activated = await apiCall(services, `${base}/proposals/${proposal.proposalId}/activate`, 'POST', {})
  assert.equal(activated.status, 200, `启用排版提案失败: ${activated.text}`)
  return proposal.proposalId
}

export async function editApprovalScreenshot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(editApprovalScreenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(editApprovalScreenshotDir, name), fullPage: true })
}

function servicesOf(
  runtime: EditorRuntime,
  seed: Omit<EditApprovalWebServices, 'apiBase' | 'webBase' | 'platform' | 'password' | 'close'>,
): EditApprovalWebServices {
  let closed = false
  return {
    apiBase: runtime.api.base,
    webBase: runtime.web.base,
    platform: runtime.platform,
    password: permissionPasswords.changed,
    ...seed,
    close: async () => {
      if (closed) return
      closed = true
      await closeParts(runtime)
    },
  }
}

async function seedEditApprovalContext(runtime: EditorRuntime): Promise<{
  email: string
  userId: string
  cookie: string
  workspaceId: string
  projectId: string
  template: { templateId: string; version: number }
  asset: { assetId: string; versionId: string }
}> {
  const email = 'web-cy-006-owner@example.test'
  const account = await createSessionAccount(runtime.api.base, email, 'CY-006 截图与样片审批用户')
  const workspaceId = await createWorkspace(runtime.api.base, email, 'CY-006 截图与样片审批空间')
  await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
  const project = await createProject(
    runtime.api.base,
    account.cookie,
    workspaceId,
    'cy',
    'CY-006 截图与样片审批项目',
  )
  const imageBytes = await readFile(resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png'))
  const asset = await uploadCyAsset(runtime.api.base, account.cookie, workspaceId, project.id, {
    bytes: imageBytes,
    fileName: 'rounded.png',
    contentType: 'image/png',
    name: '审批合成图',
    category: 'image',
    purpose: 'reference',
  })
  const target = {
    apiBase: runtime.api.base,
    cookie: account.cookie,
    workspaceId,
    projectId: project.id,
  }
  const template = await createExternalTemplate(target, {
    name: '审批动画标题',
    snapshot: animationTemplateSnapshot('审批动画标题'),
  })
  return {
    email,
    userId: account.userId,
    cookie: account.cookie,
    workspaceId,
    projectId: project.id,
    template,
    asset,
  }
}

export async function startEditApprovalWebServices(): Promise<EditApprovalWebServices> {
  await mkdir(editApprovalScreenshotDir, { recursive: true })
  const runtime = await startEditorRuntime({
    readGrantTtlSeconds: 600,
    apiLabel: 'CY-006 截图与样片审批 API',
    batchLabel: 'cy006web',
    models: true,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  try {
    const seed = await seedEditApprovalContext(runtime)
    const target = {
      apiBase: runtime.api.base,
      cookie: seed.cookie,
      workspaceId: seed.workspaceId,
      projectId: seed.projectId,
    }
    const snapshotId = await createSnapshot(target, seed.template, seed.asset, {
      width: 160,
      height: 90,
      fps: 2,
      frames: 20,
    })
    const secondSnapshotId = await createSnapshot(target, seed.template, seed.asset, {
      width: 160,
      height: 90,
      fps: 2,
      frames: 4,
    })
    const proposalId = await createLayoutProposal(target)
    return servicesOf(runtime, {
      email: seed.email,
      userId: seed.userId,
      cookie: seed.cookie,
      workspaceId: seed.workspaceId,
      projectId: seed.projectId,
      snapshotId,
      secondSnapshotId,
      proposalId,
    })
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}
