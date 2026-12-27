import assert from 'node:assert/strict'
import { execFileSync, fork } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, type Page } from '@playwright/test'
import { createTestFlowContext, startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { closeResources, type CleanupStep } from './support/startup-cleanup.mts'
import { type FlowContext, identityConfig, publicKey } from './support/identity-http-fixtures.mts'
import { createSyntheticGroup, type SyntheticGroup } from './support/projects-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './support/permissions-http-flow.mts'
import {
  assetsPath,
  completeAssetUpload,
  createGroupProject,
  getAssetDetail,
  readGrantBytes,
  requestReadGrant,
  sha256Hex,
  splitParts,
  startAssetUpload,
  uploadNewAsset,
  uploadTicketOf,
  type UploadedAsset,
} from './support/assets-http-flow.mts'

async function put(page: Page, url: string, part: number, bytes: Buffer) {
  return page.evaluate(
    async ({ url, part, data }) => {
      const target = new URL(url)
      if (target.origin !== location.origin) throw new Error('授权超出回环范围')
      target.searchParams.set('partNumber', String(part))
      const response = await fetch(target, {
        method: 'PUT',
        headers: { 'content-type': 'image/png' },
        body: new Uint8Array(data),
      })
      return response.status
    },
    { url, part, data: [...bytes] },
  )
}

const cosFixturePath = 'platform/api/test-support/cos-server.ts'

function resolveRuntimeRoot(input: {
  readonly configured?: string
  readonly repoRoot: string
  readonly gitCommonDir?: string
}): string {
  const configured = input.configured?.trim()
  if (configured) return resolve(configured)
  const candidates = [resolve(input.repoRoot, '..', 'tc-agent-runtime')]
  if (input.gitCommonDir !== undefined)
    candidates.push(resolve(dirname(input.gitCommonDir), '..', 'tc-agent-runtime'))
  return (
    [...new Set(candidates)].find((candidate) => existsSync(resolve(candidate, cosFixturePath))) ??
    candidates[0]!
  )
}

function defaultRuntimeRoot() {
  const repoRoot = resolve(import.meta.dirname, '../../..')
  const configured = process.env.OPTISENSUS_RUNTIME_ROOT
  if (configured?.trim()) return resolveRuntimeRoot({ configured, repoRoot })
  let rawCommonDir = ''
  try {
    rawCommonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    // 独立快照可以没有 Git 元数据，此时仅使用相邻目录候选。
  }
  const gitCommonDir = rawCommonDir ? resolve(repoRoot, rawCommonDir) : undefined
  return resolveRuntimeRoot({
    repoRoot,
    ...(gitCommonDir === undefined ? {} : { gitCommonDir }),
  })
}

async function startPlatform(cleanup: CleanupStep[]) {
  const root = defaultRuntimeRoot()
  const fixture = resolve(root, cosFixturePath)
  assert.ok(
    existsSync(fixture),
    `未找到 ENG-COS 中台回环夹具 ${fixture}；请设置 OPTISENSUS_RUNTIME_ROOT 指向 tc-agent-runtime 检出`,
  )
  const child = fork(fixture, { execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  const deadline = setTimeout(() => child.kill(), 170000).unref()
  const exited: Promise<unknown[]> = once(child, 'exit')
  cleanup.push(async () => {
    if (child.connected) child.disconnect()
    const [code] = await exited
    clearTimeout(deadline)
    assert.equal(code, 0)
  })
  const ready: Promise<unknown[]> = once(child, 'message')
  child.send({ ...identityConfig, publicKey: publicKey.export({ type: 'spki', format: 'pem' }) })
  const [origin] = await Promise.race([ready, exited])
  assert.ok(typeof origin === 'string')
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u)
  return { child, exited, origin }
}

async function startBusinessApi(cleanup: CleanupStep[], origin: string): Promise<FlowContext> {
  const env = await startApiHttpTestEnvironment({
    batch: 'engcos',
    label: 'ENG-COS',
    extraEnv: { TC_PLATFORM_BASE_URL: origin },
  })
  cleanup.push(() => env.stop())
  return createTestFlowContext(env)
}

async function openFixture(cleanup: CleanupStep[], origin: string) {
  const browser = await chromium.launch()
  cleanup.push(() => browser.close())
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width: 460, height: 320 },
    deviceScaleFactor: 2,
  })
  await page.route('**/*', (route) => {
    const target = new URL(route.request().url())
    if (target.origin !== origin) return route.abort()
    if (target.pathname === '/fixture')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>ENG-COS</title><style>body{font:15px system-ui;color:#183359}figure{display:flex;align-items:center;gap:24px;margin:12px;padding:8px;background:#eff5fc}figcaption{width:32px}</style><body></body>',
      })
    return route.continue()
  })
  await page.goto(origin + '/fixture')
  return page
}

async function makeImages(page: Page) {
  const makePng = (color: string) =>
    page.evaluate((color) => {
      const canvas = document.createElement('canvas')
      canvas.width = 80
      canvas.height = 40
      const context = canvas.getContext('2d')!
      context.fillStyle = color
      context.fillRect(0, 0, 80, 40)
      context.fillStyle = '#fff'
      context.fillText('MP-002', 18, 24)
      return canvas.toDataURL().split(',')[1]!
    }, color)
  const bytes = Buffer.from(await makePng('#195dad'), 'base64')
  const replacement = Buffer.from(await makePng('#196b42'), 'base64')
  return { bytes, replacement }
}

async function uploadAndConfirm(
  ctx: FlowContext,
  page: Page,
  workbench: SyntheticGroup['workbench'],
  bytes: Buffer,
  platform: PlatformFixture,
) {
  const group = await createSyntheticGroup(ctx, 'cos-' + workbench, workbench)
  const project = await createGroupProject(ctx, group, 'COS ' + workbench)
  const path = assetsPath(group, project.id)
  const cookie = group.account.cookie
  const input = { fileName: 'frame.png', contentType: 'image/png', byteSize: bytes.length }
  const { ticket } = await startAssetUpload(ctx, group, project, input)
  const parts = splitParts(bytes, ticket.partSizeBytes)
  assert.ok(parts.length > 1)
  assert.equal(await put(page, ticket.uploadGrant.url, 1, parts[0]!), 200)
  const renewed = uploadTicketOf(
    await ctx.client.request(path + '/uploads/' + ticket.uploadId + '/grant', { method: 'POST', cookie }),
    200,
  )
  assert.notEqual(renewed.uploadGrant.url, ticket.uploadGrant.url)
  assert.deepEqual(
    renewed.uploadedParts.map((part) => part.partNumber),
    [1],
  )
  assert.equal(await put(page, ticket.uploadGrant.url, 2, parts[1]!), 403)
  await advanceGrantClock(platform)
  assert.equal(await put(page, renewed.uploadGrant.url, 2, parts[1]!), 403)
  const resumed = uploadTicketOf(
    await ctx.client.request(path + '/uploads/' + ticket.uploadId + '/grant', { method: 'POST', cookie }),
    200,
  )
  assert.notEqual(resumed.uploadGrant.url, renewed.uploadGrant.url)
  assert.deepEqual(
    resumed.uploadedParts.map((part) => part.partNumber),
    [1],
  )
  for (let i = 1; i < parts.length; i++)
    assert.equal(await put(page, resumed.uploadGrant.url, i + 1, parts[i]!), 200)
  const metadata = { name: 'frame', category: 'image', purpose: 'reference' }
  const body = { ...metadata, sha256: sha256Hex(bytes) }
  if (workbench === 'ic') {
    const lost = await completeAssetUpload(ctx, group, project, ticket.uploadId, body, 503)
    assert.equal((lost.body as { code: string }).code, 'PLATFORM_UNAVAILABLE')
  }
  const completed = await completeAssetUpload(ctx, group, project, ticket.uploadId, body)
  const { asset, version } = completed.body as UploadedAsset
  assert.equal(version.sha256, body.sha256)
  const repeated = await completeAssetUpload(ctx, group, project, ticket.uploadId, body, 200)
  assert.equal((repeated.body as UploadedAsset).version.versionId, version.versionId)
  return { ctx, workbench, group, project, path, cookie, input, metadata, asset, version, bytes }
}

type UploadScenario = Awaited<ReturnType<typeof uploadAndConfirm>>

type PlatformFixture = Awaited<ReturnType<typeof startPlatform>>

async function advanceGrantClock({ child, exited }: PlatformFixture) {
  const reply: Promise<unknown[]> = once(child, 'message', { signal: AbortSignal.timeout(10000) })
  child.send('expire-grants')
  const [result] = await Promise.race([reply, exited])
  assert.equal(result, 'advanced')
}

async function checkPreviewAndRange(page: Page, scenario: UploadScenario, platform: PlatformFixture) {
  const { ctx, workbench, group, project, asset, version, bytes } = scenario
  const preview = await requestReadGrant(ctx, group, project, asset.id, version.versionId)
  const dimensions = await page.evaluate(
    async ({ url, workbench }) => {
      const image = new Image()
      image.src = url
      await image.decode()
      const figure = document.createElement('figure')
      const caption = document.createElement('figcaption')
      caption.textContent = workbench.toUpperCase()
      figure.append(caption, image)
      document.body.append(figure)
      return [image.naturalWidth, image.naturalHeight]
    },
    { url: (preview.body as { grant: { url: string } }).grant.url, workbench },
  )
  assert.deepEqual(dimensions, [80, 40])
  const invalid = await readGrantBytes(preview, 'bytes=' + bytes.length + '-')
  assert.equal(invalid.status, 416)
  assert.equal(invalid.headers.get('content-range'), 'bytes */' + bytes.length)
  assert.equal(invalid.bytes.length, 0)
  const range = await readGrantBytes(preview, 'bytes=2-5')
  assert.equal(range.status, 206)
  assert.equal(range.headers.get('content-range'), 'bytes 2-5/' + bytes.length)
  assert.deepEqual(range.bytes, bytes.subarray(2, 6))
  await advanceGrantClock(platform)
  assert.equal((await readGrantBytes(preview)).status, 403)
  const fresh = await requestReadGrant(ctx, group, project, asset.id, version.versionId)
  assert.deepEqual((await readGrantBytes(fresh)).bytes, bytes)
  await page.evaluate(
    ({ status, range }) => {
      document.querySelector('figure:last-child')?.append('HTTP ' + status + ' · ' + range)
    },
    { status: range.status, range: range.headers.get('content-range') },
  )
}

async function leaveInterruptedUpload(page: Page, scenario: UploadScenario) {
  const { ctx, group, project, input, bytes } = scenario
  const { ticket } = await startAssetUpload(ctx, group, project, input)
  const first = bytes.subarray(0, ticket.partSizeBytes)
  assert.equal(await put(page, ticket.uploadGrant.url, 1, first), 200)
}

async function checkViewerAccess(scenario: UploadScenario) {
  const { ctx, workbench, group, project, cookie, path, input, asset, version, bytes } = scenario
  const viewer = await createActiveAccount(ctx, workbench + '-viewer@example.test', '只读')
  await acceptInvitation(
    ctx,
    viewer.cookie,
    await inviteMember(ctx, cookie, group.workspaceId, viewer.email, 'viewer'),
  )
  assert.equal(
    (await ctx.client.request(path + '/uploads', { method: 'POST', cookie: viewer.cookie, body: input }))
      .status,
    403,
  )
  const denied = await ctx.client.request(path + '/' + asset.id, { method: 'DELETE', cookie: viewer.cookie })
  assert.equal(denied.status, 403)
  const view = await requestReadGrant(
    ctx,
    { ...group, account: viewer },
    project,
    asset.id,
    version.versionId,
  )
  assert.deepEqual((await readGrantBytes(view)).bytes, bytes)
}

async function checkReplacementAndDeletion(scenario: UploadScenario, replacement: Buffer) {
  const { ctx, group, project, metadata, input, asset, version, path, cookie, bytes } = scenario
  const next = await uploadNewAsset(ctx, group, project, {
    ...metadata,
    fileName: input.fileName,
    bytes: replacement,
    assetId: asset.id,
  })
  assert.notEqual(next.version.versionId, version.versionId)
  const current = await requestReadGrant(ctx, group, project, asset.id, next.version.versionId)
  assert.deepEqual((await readGrantBytes(current)).bytes, replacement)
  const detail = await getAssetDetail(ctx, group, project, asset.id)
  assert.equal(
    (detail.body as { asset: { reference: { versionId: string } } }).asset.reference.versionId,
    version.versionId,
  )
  assert.equal((await ctx.client.request(path + '/' + asset.id, { method: 'DELETE', cookie })).status, 200)
  const download = await requestReadGrant(ctx, group, project, asset.id, version.versionId, 'transfer')
  assert.deepEqual((await readGrantBytes(download)).bytes, bytes)
}

test('ENG-COS 中台根目录支持显式指定、仓库相邻目录与 Git worktree', () => {
  const root = mkdtempSync(join(tmpdir(), 'eng-cos-runtime-root-'))
  try {
    const repoRoot = join(root, 'worktrees', 'optisensus')
    const sibling = join(root, 'worktrees', 'tc-agent-runtime')
    const mainRuntime = join(root, 'tc-agent-runtime')
    const configured = join(root, 'configured-runtime')
    const gitCommonDir = join(root, 'main', '.git')
    mkdirSync(gitCommonDir, { recursive: true })
    for (const candidate of [sibling, mainRuntime, configured]) {
      mkdirSync(dirname(resolve(candidate, cosFixturePath)), { recursive: true })
      writeFileSync(resolve(candidate, cosFixturePath), '')
    }
    assert.equal(
      resolveRuntimeRoot({ configured, repoRoot, gitCommonDir }),
      resolve(configured),
      '显式配置必须优先，即使其他候选也存在',
    )
    assert.equal(resolveRuntimeRoot({ repoRoot, gitCommonDir }), resolve(sibling))
    rmSync(sibling, { recursive: true, force: true })
    assert.equal(
      resolveRuntimeRoot({ repoRoot, gitCommonDir }),
      resolve(mainRuntime),
      '嵌套 worktree 应通过主仓 Git common dir 找到相邻中台',
    )
    const missing = join(root, 'missing-runtime')
    assert.equal(
      resolveRuntimeRoot({ configured: missing, repoRoot, gitCommonDir }),
      resolve(missing),
      '显式配置不存在时不得静默改用其他中台目录',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('ENG-COS 三台业务 HTTP 经 MP-002 写入私有模拟桶并读回', { timeout: 180000 }, async (t) => {
  const cleanup: CleanupStep[] = []
  t.after(() => closeResources(cleanup))
  const platform = await startPlatform(cleanup)
  const { child, exited, origin } = platform
  const ctx = await startBusinessApi(cleanup, origin)
  const page = await openFixture(cleanup, origin)
  const { bytes, replacement } = await makeImages(page)
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    await t.test(workbench, async () => {
      const scenario = await uploadAndConfirm(ctx, page, workbench, bytes, platform)
      await checkPreviewAndRange(page, scenario, platform)
      await checkViewerAccess(scenario)
      await checkReplacementAndDeletion(scenario, replacement)
      await leaveInterruptedUpload(page, scenario)
    })
  }
  if (process.env.ENG_COS_SCREENSHOT)
    await page.locator('body').screenshot({ path: process.env.ENG_COS_SCREENSHOT })
  const summary: Promise<unknown[]> = once(child, 'message')
  child.send('verify')
  assert.deepEqual((await Promise.race([summary, exited]))[0], {
    objects: 6,
    scopes: 3,
    interruptedFiles: 3,
    cleanedUploads: 3,
    files: 0,
    remaining: 0,
  })
})
