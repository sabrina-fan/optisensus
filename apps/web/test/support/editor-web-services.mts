import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import type { Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import { root } from './identity-fixtures.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  type SessionAccount,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'
import {
  closeParts,
  configureFixtures,
  generateEditorSource,
  generateProxyBytes,
  generateReplacementPng,
  sha256Of,
  startEditorRuntime,
  uploadCyAsset,
  type EditorRuntime,
  type UploadedAsset,
} from './editor-web-infra.mts'

const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-001')

export type EditorWebServices = {
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  simulator: Mp003Simulator
  email: string
  password: string
  cookie: string
  workspaceId: string
  projectId: string
  sourceAssetId: string
  sourceVersionId: string
  sourceSha256: string
  imageAssetId: string
  imageVersionId: string
  imageSha256: string
  close: () => Promise<void>
}

type PreparedAccount = {
  account: SessionAccount
  workspaceId: string
  projectId: string
}

type EditorSeed = {
  prepared: PreparedAccount
  source: UploadedAsset
  image: UploadedAsset
  sourceBytes: Buffer
  imageBytes: Buffer
}

async function prepareAccount(apiBase: string): Promise<PreparedAccount> {
  const email = 'web-cy-001-owner@example.test'
  const account = await createSessionAccount(apiBase, email, 'CY-001 工程剪辑用户')
  const workspaceId = await createWorkspace(apiBase, email, 'CY-001 工程剪辑空间')
  await grantEntitlement(apiBase, account.cookie, workspaceId, 'cy')
  const project = await createProject(apiBase, account.cookie, workspaceId, 'cy', 'CY-001 工程剪辑项目')
  return { account, workspaceId, projectId: project.id }
}

async function uploadEditorAssets(
  apiBase: string,
  prepared: PreparedAccount,
  sourceBytes: Buffer,
  imageBytes: Buffer,
): Promise<{ source: UploadedAsset; image: UploadedAsset }> {
  const cookie = prepared.account.cookie
  const source = await uploadCyAsset(apiBase, cookie, prepared.workspaceId, prepared.projectId, {
    bytes: sourceBytes,
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    name: '源口播视频',
    category: 'video',
    purpose: 'source',
  })
  const image = await uploadCyAsset(apiBase, cookie, prepared.workspaceId, prepared.projectId, {
    bytes: imageBytes,
    fileName: 'replacement.png',
    contentType: 'image/png',
    name: '首秒替换图',
    category: 'image',
    purpose: 'reference',
  })
  return { source, image }
}

function editorWebServicesOf(runtime: EditorRuntime, seed: EditorSeed): EditorWebServices {
  let closed = false
  return {
    apiBase: runtime.api.base,
    webBase: runtime.web.base,
    platform: runtime.platform,
    simulator: runtime.simulator,
    email: seed.prepared.account.email,
    password: permissionPasswords.changed,
    cookie: seed.prepared.account.cookie,
    workspaceId: seed.prepared.workspaceId,
    projectId: seed.prepared.projectId,
    sourceAssetId: seed.source.assetId,
    sourceVersionId: seed.source.versionId,
    sourceSha256: sha256Of(seed.sourceBytes),
    imageAssetId: seed.image.assetId,
    imageVersionId: seed.image.versionId,
    imageSha256: sha256Of(seed.imageBytes),
    close: async () => {
      if (closed) return
      closed = true
      await closeParts(runtime)
    },
  }
}

export async function startEditorWebServices(
  options: { sourceBytes?: Buffer } = {},
): Promise<EditorWebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const proxyBytes = await generateProxyBytes()
  const sourceBytes = options.sourceBytes ?? (await generateEditorSource())
  const imageBytes = await generateReplacementPng()
  const runtime = await startEditorRuntime({ partSizeBytes: 1024 * 1024 })
  try {
    const prepared = await prepareAccount(runtime.api.base)
    const { source, image } = await uploadEditorAssets(runtime.api.base, prepared, sourceBytes, imageBytes)
    configureFixtures(runtime.simulator, source.versionId, proxyBytes)
    return editorWebServicesOf(runtime, { prepared, source, image, sourceBytes, imageBytes })
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}

export async function editorScreenshot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

function editorApiUrl(services: EditorWebServices, suffix = ''): string {
  return `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${services.projectId}/editor${suffix}`
}

export async function saveExternalRevision(
  services: EditorWebServices,
  body: {
    expectedRevision: number
    replacements: { fromFrame: number; toFrame: number; assetId: string; versionId: string }[]
    subtitles: { id?: string; fromFrame: number; toFrame: number; text: string }[]
  },
): Promise<{ status: number; body: Record<string, unknown>; text: string }> {
  const response = await fetch(editorApiUrl(services, '/revisions'), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Cookie: services.cookie,
    },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  let parsed: unknown = {}
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = {}
  }
  return {
    status: response.status,
    body: typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {},
    text,
  }
}

export async function readExternalState(services: EditorWebServices): Promise<{
  initialized: boolean
  currentRevision: number | null
  revisions: Record<string, unknown>[]
}> {
  const response = await fetch(editorApiUrl(services), {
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
