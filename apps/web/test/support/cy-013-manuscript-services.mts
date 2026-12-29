import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { root } from './identity-fixtures.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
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

const manuscriptScreenshotDir = resolve(
  root,
  process.env.CY013_SCREENSHOT_DIR ?? '.scratch/delivery/evidence/cy-013',
)

export type ManuscriptWebServices = {
  apiBase: string
  webBase: string
  platformOrigin: string
  simulatorOrigin: string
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
  secondImageAssetId: string
  secondImageVersionId: string
  close: () => Promise<void>
}

export type ManuscriptExternalState = {
  initialized: boolean
  currentRevision: number | null
  revisions: { revision: number; description: string; insertionCount: number }[]
}

export type ManuscriptRevisionView = {
  revision: number
  snapshot: {
    source: { fileName: string; paragraphs: string[] }
    alignment: { mode: string }
    punctuation: { issues: { kind: string }[]; clean: boolean }
    cues: { text: string; corrected: boolean; edited: boolean }[]
    insertions: { startFrame: number; endFrame: number; label: string; asset: { assetId: string } }[]
  }
  plan: {
    segments: {
      kind: string
      fromFrame: number
      toFrame: number
      label?: string
      asset?: { assetId: string }
    }[]
  }
}

type SessionSeed = {
  email: string
  cookie: string
  workspaceId: string
  projectId: string
}

type AssetSeed = {
  source: UploadedAsset
  image: UploadedAsset
  secondImage: UploadedAsset
}

type ManuscriptSeed = SessionSeed & AssetSeed & { sourceBytes: Buffer }

function manuscriptApiBase(
  services: Pick<ManuscriptWebServices, 'apiBase' | 'workspaceId' | 'projectId'>,
): string {
  return `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${services.projectId}/manuscripts`
}

function editorInitBody(seed: ManuscriptSeed): Record<string, unknown> {
  return {
    source: { assetId: seed.source.assetId, versionId: seed.source.versionId },
    width: 1080,
    height: 1920,
    fps: 30,
    frameCount: 150,
    subtitles: [
      { fromFrame: 0, toFrame: 45, text: '今天去公圆' },
      { fromFrame: 45, toFrame: 90, text: '看到一只猫' },
    ],
  }
}

async function initializeEditorViaApi(apiBase: string, seed: ManuscriptSeed): Promise<void> {
  const url = `${apiBase}/v1/workbench/workspaces/${seed.workspaceId}/workbenches/cy/projects/${seed.projectId}/editor/init`
  const response = await fetch(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Cookie: seed.cookie },
    body: JSON.stringify(editorInitBody(seed)),
  })
  const text = await response.text()
  assert.equal(response.status, 201, `初始化编辑器失败: ${text}`)
}

async function uploadImageAsset(
  apiBase: string,
  seed: SessionSeed,
  bytes: Buffer,
  input: { fileName: string; name: string },
): Promise<UploadedAsset> {
  return await uploadCyAsset(apiBase, seed.cookie, seed.workspaceId, seed.projectId, {
    bytes,
    fileName: input.fileName,
    contentType: 'image/png',
    name: input.name,
    category: 'image',
    purpose: 'reference',
  })
}

async function uploadProjectAssets(
  apiBase: string,
  seed: SessionSeed,
  sourceBytes: Buffer,
  imageBytes: Buffer,
): Promise<AssetSeed> {
  const source = await uploadCyAsset(apiBase, seed.cookie, seed.workspaceId, seed.projectId, {
    bytes: sourceBytes,
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    name: '原稿样片视频',
    category: 'video',
    purpose: 'source',
  })
  const image = await uploadImageAsset(apiBase, seed, imageBytes, {
    fileName: 'bars.png',
    name: '柱状图截图',
  })
  const secondImage = await uploadImageAsset(apiBase, seed, imageBytes, {
    fileName: 'cat.png',
    name: '猫咪截图',
  })
  return { source, image, secondImage }
}

async function prepareSession(runtime: EditorRuntime): Promise<SessionSeed> {
  const email = 'web-cy-013-owner@example.test'
  const account = await createSessionAccount(runtime.api.base, email, 'CY-013 原稿校对用户')
  const workspaceId = await createWorkspace(runtime.api.base, email, 'CY-013 原稿校对空间')
  await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
  const project = await createProject(
    runtime.api.base,
    account.cookie,
    workspaceId,
    'cy',
    'CY-013 原稿校对项目',
  )
  return { email, cookie: account.cookie, workspaceId, projectId: project.id }
}

function servicesOf(runtime: EditorRuntime, seed: ManuscriptSeed): ManuscriptWebServices {
  let closed = false
  return {
    apiBase: runtime.api.base,
    webBase: runtime.web.base,
    platformOrigin: new URL(runtime.platform.url).origin,
    simulatorOrigin: new URL(runtime.simulator.url).origin,
    email: seed.email,
    password: permissionPasswords.changed,
    cookie: seed.cookie,
    workspaceId: seed.workspaceId,
    projectId: seed.projectId,
    sourceAssetId: seed.source.assetId,
    sourceVersionId: seed.source.versionId,
    sourceSha256: sha256Of(seed.sourceBytes),
    imageAssetId: seed.image.assetId,
    imageVersionId: seed.image.versionId,
    secondImageAssetId: seed.secondImage.assetId,
    secondImageVersionId: seed.secondImage.versionId,
    close: async () => {
      if (closed) return
      closed = true
      await closeParts(runtime)
    },
  }
}

export async function startManuscriptWebServices(): Promise<ManuscriptWebServices> {
  await mkdir(manuscriptScreenshotDir, { recursive: true })
  const [proxyBytes, imageBytes] = await Promise.all([generateProxyBytes(), generateReplacementPng()])
  const sourceBytes = await generateEditorSource()
  const runtime = await startEditorRuntime({
    partSizeBytes: 1024 * 1024,
    batchLabel: 'cy013web',
    apiLabel: 'CY-013 原稿校对 API',
  })
  try {
    const session = await prepareSession(runtime)
    const assets = await uploadProjectAssets(runtime.api.base, session, sourceBytes, imageBytes)
    configureFixtures(runtime.simulator, assets.source.versionId, proxyBytes)
    const seed = { ...session, ...assets, sourceBytes }
    await initializeEditorViaApi(runtime.api.base, seed)
    return servicesOf(runtime, seed)
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}

export async function readManuscriptState(services: ManuscriptWebServices): Promise<ManuscriptExternalState> {
  const response = await fetch(manuscriptApiBase(services), {
    headers: { Accept: 'application/json', Cookie: services.cookie },
  })
  const text = await response.text()
  assert.equal(response.status, 200, `读取原稿状态失败: ${text}`)
  const payload = JSON.parse(text) as {
    manuscript: {
      initialized: boolean
      currentRevision: number | null
      revisions: { revision: number; description: string; insertionCount: number }[]
    }
  }
  return payload.manuscript
}

export async function readManuscriptRevision(
  services: ManuscriptWebServices,
  revision: number,
): Promise<ManuscriptRevisionView> {
  const response = await fetch(`${manuscriptApiBase(services)}/revisions/${revision}`, {
    headers: { Accept: 'application/json', Cookie: services.cookie },
  })
  const text = await response.text()
  assert.equal(response.status, 200, `读取修订 ${revision} 失败: ${text}`)
  return (JSON.parse(text) as { detail: ManuscriptRevisionView }).detail
}

export async function manuscriptScreenshot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(manuscriptScreenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(manuscriptScreenshotDir, name), fullPage: true })
}
