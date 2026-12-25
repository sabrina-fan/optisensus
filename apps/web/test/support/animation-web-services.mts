import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import {
  chromiumPathForTests,
  ffmpegPathForTests,
  ffprobePathForTests,
} from '../../../api/test/support/hypit-fixtures.mts'
import { root } from './identity-fixtures.mts'
import {
  closeParts,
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

const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-003')

export const ANIMATION_TEMPLATE_NAME = '合成卡片模板'
export const ANIMATION_TITLE_V1 = '模板 v1 标题'
export const ANIMATION_TITLE_V2 = '模板 v2 新标题'
export const ANIMATION_FORBIDDEN_TEMPLATE_NAME = '未授权配方模板'
export const ANIMATION_FORBIDDEN_TITLE = '未授权配方'

export type AnimationWebServices = {
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  email: string
  password: string
  cookie: string
  workspaceId: string
  projectId: string
  assetId: string
  assetVersionId: string
  assetSha256: string
  templateId: string
  close: () => Promise<void>
}

type AnimationApiTarget = Pick<AnimationWebServices, 'apiBase' | 'cookie' | 'workspaceId'>

type JsonResponse = { status: number; body: Record<string, unknown>; text: string }

export function animationsUrl(target: AnimationApiTarget, projectId: string, suffix = ''): string {
  return `${target.apiBase}/v1/workbench/workspaces/${target.workspaceId}/workbenches/cy/projects/${projectId}/animations${suffix}`
}

export function templatesUrl(
  target: Pick<AnimationApiTarget, 'apiBase' | 'workspaceId'>,
  suffix = '',
): string {
  return `${target.apiBase}/v1/workbench/workspaces/${target.workspaceId}/workbenches/cy/templates${suffix}`
}

export function animationTemplateSnapshot(
  title: string,
  overrides: {
    recipe?: { id: string; version: number }
    effect?: string
    font?: { family: string }
    audio?: { mode: string }
  } = {},
): Record<string, unknown> {
  return {
    format: 'optisensus.animation-template@1',
    recipe: overrides.recipe ?? { id: 'card-motion', version: 1 },
    effect: overrides.effect ?? 'motion-bar',
    title,
    font: overrides.font ?? { family: 'Noto Sans CJK SC' },
    audio: overrides.audio ?? { mode: 'silent' },
  }
}

async function apiJson(
  target: AnimationApiTarget,
  url: string,
  method: 'GET' | 'POST' | 'PATCH',
  body?: unknown,
): Promise<JsonResponse> {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      Cookie: target.cookie,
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

export async function createExternalTemplate(
  target: AnimationApiTarget,
  input: { name: string; snapshot: Record<string, unknown> },
): Promise<{ templateId: string; version: number }> {
  const response = await apiJson(target, templatesUrl(target), 'POST', {
    kind: 'editing-style',
    name: input.name,
    snapshot: input.snapshot,
  })
  assert.equal(response.status, 201, `创建动画模板失败: ${response.text}`)
  const template = response.body.template as { templateId?: string; version?: number } | undefined
  assert.ok(template?.templateId && typeof template.version === 'number', `模板响应异常: ${response.text}`)
  return { templateId: template.templateId, version: template.version }
}

export async function updateExternalTemplate(
  target: AnimationApiTarget,
  input: {
    templateId: string
    expectedVersion: number
    snapshot: Record<string, unknown>
  },
): Promise<{ version: number }> {
  const response = await apiJson(
    target,
    templatesUrl(target, `/${encodeURIComponent(input.templateId)}`),
    'PATCH',
    { kind: 'editing-style', expectedVersion: input.expectedVersion, snapshot: input.snapshot },
  )
  assert.equal(response.status, 200, `更新动画模板失败: ${response.text}`)
  const template = response.body.template as { version?: number } | undefined
  const version = template?.version
  assert.ok(typeof version === 'number', `模板更新响应异常: ${response.text}`)
  return { version }
}

export async function readExternalTemplate(
  target: AnimationApiTarget,
  templateId: string,
  version: number,
): Promise<Record<string, unknown>> {
  const query = new URLSearchParams({ kind: 'editing-style', version: String(version) })
  const response = await apiJson(
    target,
    templatesUrl(target, `/${encodeURIComponent(templateId)}?${query.toString()}`),
    'GET',
  )
  assert.equal(response.status, 200, `读取动画模板失败: ${response.text}`)
  return response.body.template as Record<string, unknown>
}

export async function listExternalSnapshots(
  target: AnimationApiTarget,
  projectId: string,
): Promise<Record<string, unknown>[]> {
  const response = await apiJson(target, animationsUrl(target, projectId, '/snapshots'), 'GET')
  assert.equal(response.status, 200, `读取动画快照失败: ${response.text}`)
  const snapshots = response.body.snapshots
  assert.ok(Array.isArray(snapshots), `动画快照列表响应异常: ${response.text}`)
  return snapshots as Record<string, unknown>[]
}

export async function animationScreenshot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

function servicesOf(
  runtime: EditorRuntime,
  seed: {
    email: string
    cookie: string
    workspaceId: string
    projectId: string
    assetId: string
    assetVersionId: string
    assetSha256: string
    templateId: string
  },
): AnimationWebServices {
  let closed = false
  return {
    apiBase: runtime.api.base,
    webBase: runtime.web.base,
    platform: runtime.platform,
    email: seed.email,
    password: permissionPasswords.changed,
    cookie: seed.cookie,
    workspaceId: seed.workspaceId,
    projectId: seed.projectId,
    assetId: seed.assetId,
    assetVersionId: seed.assetVersionId,
    assetSha256: seed.assetSha256,
    templateId: seed.templateId,
    close: async () => {
      if (closed) return
      closed = true
      await closeParts(runtime)
    },
  }
}

export async function startAnimationWebServices(): Promise<AnimationWebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const runtime = await startEditorRuntime({
    readGrantTtlSeconds: 600,
    apiLabel: 'CY-003 代码动画 API',
    batchLabel: 'cy003web',
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  try {
    const email = 'web-cy-003-owner@example.test'
    const account = await createSessionAccount(runtime.api.base, email, 'CY-003 代码动画用户')
    const workspaceId = await createWorkspace(runtime.api.base, email, 'CY-003 代码动画空间')
    await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
    const project = await createProject(
      runtime.api.base,
      account.cookie,
      workspaceId,
      'cy',
      'CY-003 代码动画项目',
    )
    const imageBytes = await readFile(resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png'))
    const image = await uploadCyAsset(runtime.api.base, account.cookie, workspaceId, project.id, {
      bytes: imageBytes,
      fileName: 'rounded.png',
      contentType: 'image/png',
      name: '动画合成图',
      category: 'image',
      purpose: 'reference',
    })
    const target = { apiBase: runtime.api.base, cookie: account.cookie, workspaceId }
    const template = await createExternalTemplate(target, {
      name: ANIMATION_TEMPLATE_NAME,
      snapshot: animationTemplateSnapshot(ANIMATION_TITLE_V1),
    })
    return servicesOf(runtime, {
      email,
      cookie: account.cookie,
      workspaceId,
      projectId: project.id,
      assetId: image.assetId,
      assetVersionId: image.versionId,
      assetSha256: sha256Of(imageBytes),
      templateId: template.templateId,
    })
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}
