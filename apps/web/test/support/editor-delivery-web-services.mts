import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import { sixPagePdf } from '../../../api/test/support/book-pdf-fixture.mts'
import type { Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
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
  configureDeliveryFixtures,
  generateEditorSource,
  generateReplacementPng,
  startEditorRuntime,
  uploadCyAsset,
  type EditorRuntime,
  type UploadedAsset,
} from './editor-web-infra.mts'

const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-016')

type DeliveryMedia = { sourceMp4: Buffer; imagePng: Buffer }

export type DeliverySourceSeed = {
  projectId: string
  projectName: string
  sourceAssetId: string
  sourceVersionId: string
}

type DeliveryBook = {
  id: string
  title: string
  version: number
  pageCount: number
  coverPage: number
}

export type DeliveryWebServices = {
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  simulator: Mp003Simulator
  email: string
  password: string
  cookie: string
  workspaceId: string
  autoSource: DeliverySourceSeed
  bookSource: DeliverySourceSeed
  missingSource: DeliverySourceSeed
  book: DeliveryBook
  media: DeliveryMedia
  uploadReplacement: (projectId: string) => Promise<UploadedAsset>
  close: () => Promise<void>
}

async function deliveryMediaBytes(): Promise<DeliveryMedia> {
  return { sourceMp4: await generateEditorSource(320, 568, 24), imagePng: await generateReplacementPng() }
}

async function seedSourceProject(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  name: string,
  sourceBytes: Buffer,
): Promise<DeliverySourceSeed> {
  const project = await createProject(apiBase, cookie, workspaceId, 'cy', name)
  const source = await uploadCyAsset(apiBase, cookie, workspaceId, project.id, {
    bytes: sourceBytes,
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    name: '源成片视频',
    category: 'video',
    purpose: 'source',
  })
  return {
    projectId: project.id,
    projectName: project.name,
    sourceAssetId: source.assetId,
    sourceVersionId: source.versionId,
  }
}

async function importBook(apiBase: string, cookie: string, workspaceId: string): Promise<DeliveryBook> {
  const pdf = sixPagePdf()
  const response = await fetch(`${apiBase}/v1/workbench/workspaces/${workspaceId}/workbenches/cy/books`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/pdf',
      'X-Filename': encodeURIComponent('cy016-draft.pdf'),
      Cookie: cookie,
    },
    body: new Uint8Array(pdf),
  })
  const text = await response.text()
  assert.equal(response.status, 201, `图书导入失败: ${text}`)
  const parsed = JSON.parse(text) as {
    book: { id: string; title: string; version: number; pageCount: number; coverPage: number }
  }
  return {
    id: parsed.book.id,
    title: parsed.book.title,
    version: parsed.book.version,
    pageCount: parsed.book.pageCount,
    coverPage: parsed.book.coverPage,
  }
}

type PreparedSeeds = {
  autoSource: DeliverySourceSeed
  bookSource: DeliverySourceSeed
  missingSource: DeliverySourceSeed
  book: DeliveryBook
}

async function seedAllSources(input: {
  apiBase: string
  cookie: string
  workspaceId: string
  simulator: Mp003Simulator
  media: DeliveryMedia
}): Promise<PreparedSeeds> {
  const sources: DeliverySourceSeed[] = []
  for (const name of ['CY-016 自动剪辑来源工程', 'CY-016 图书草稿来源工程', 'CY-016 缺素材来源工程']) {
    const seed = await seedSourceProject(
      input.apiBase,
      input.cookie,
      input.workspaceId,
      name,
      input.media.sourceMp4,
    )
    configureDeliveryFixtures(input.simulator, seed.sourceVersionId, input.media.sourceMp4)
    sources.push(seed)
  }
  return {
    autoSource: sources[0]!,
    bookSource: sources[1]!,
    missingSource: sources[2]!,
    book: await importBook(input.apiBase, input.cookie, input.workspaceId),
  }
}

function runtimeClosed(runtime: EditorRuntime): () => Promise<void> {
  let closed = false
  return async () => {
    if (closed) return
    closed = true
    await closeParts(runtime)
  }
}

export async function startDeliveryWebServices(): Promise<DeliveryWebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const media = await deliveryMediaBytes()
  const runtime = await startEditorRuntime({
    partSizeBytes: 1024 * 1024,
    batchLabel: 'cy016web',
    apiLabel: 'CY-016 成片交付 API',
  })
  try {
    const email = 'web-cy-016-owner@example.test'
    const account = await createSessionAccount(runtime.api.base, email, 'CY-016 成片交接用户')
    const workspaceId = await createWorkspace(runtime.api.base, email, 'CY-016 成片交接空间')
    await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
    const seeds = await seedAllSources({
      apiBase: runtime.api.base,
      cookie: account.cookie,
      workspaceId,
      simulator: runtime.simulator,
      media,
    })
    return {
      apiBase: runtime.api.base,
      webBase: runtime.web.base,
      platform: runtime.platform,
      simulator: runtime.simulator,
      email,
      password: permissionPasswords.changed,
      cookie: account.cookie,
      workspaceId,
      ...seeds,
      media,
      uploadReplacement: (projectId: string) =>
        uploadCyAsset(runtime.api.base, account.cookie, workspaceId, projectId, {
          bytes: media.imagePng,
          fileName: 'replacement.png',
          contentType: 'image/png',
          name: '首秒替换图',
          category: 'image',
          purpose: 'reference',
        }),
      close: runtimeClosed(runtime),
    }
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}

export async function deliveryScreenshot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}
