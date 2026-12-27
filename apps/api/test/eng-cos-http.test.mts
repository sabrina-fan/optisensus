import assert from 'node:assert/strict'
import { execFileSync, fork } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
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
  type UploadTicket,
  uploadTicketOf,
  type UploadedAsset,
} from './support/assets-http-flow.mts'
import {
  captureEvidence,
  openFixture,
  put,
  rejectCorruptPart,
  type UploadBrowser,
} from './support/eng-cos-browser.mts'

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

async function startPlatform(cleanup: CleanupStep[], direct: boolean) {
  const root = defaultRuntimeRoot()
  const fixture = resolve(root, cosFixturePath)
  assert.ok(
    existsSync(fixture),
    `未找到 ENG-COS 中台回环夹具 ${fixture}；请设置 OPTISENSUS_RUNTIME_ROOT 指向 tc-agent-runtime 检出`,
  )
  const child = fork(fixture, {
    env: { ...process.env, PLATFORM_COS_DIRECT_UPLOAD: 'false' },
    execArgv: [],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  })
  const deadline = setTimeout(() => child.kill(), 170000).unref()
  const exited: Promise<unknown[]> = once(child, 'exit')
  cleanup.push(async () => {
    if (child.connected) child.disconnect()
    const [code] = await exited
    clearTimeout(deadline)
    assert.equal(code, 0)
  })
  const ready: Promise<unknown[]> = once(child, 'message')
  child.send({
    ...identityConfig,
    directUpload: String(direct),
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
  })
  const [origin] = await Promise.race([ready, exited])
  assert.ok(typeof origin === 'string')
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u)
  if (!direct) return { child, exited, origin }
  const reply: Promise<unknown[]> = once(child, 'message', { signal: AbortSignal.timeout(10000) })
  child.send('bucket-origin')
  const [bucket] = await Promise.race([reply, exited])
  assert.ok(typeof bucket === 'string')
  assert.match(bucket, /^http:\/\/127\.0\.0\.1:\d+$/u)
  assert.notEqual(bucket, origin)
  return { child, exited, origin, bucket }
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
  browser: UploadBrowser,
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
  const renew = async (actor = cookie) =>
    ctx.client.request(path + '/uploads/' + ticket.uploadId + '/grant', { method: 'POST', cookie: actor })
  const viewer = await createActiveAccount(ctx, workbench + '-viewer@example.test', '只读')
  await acceptInvitation(
    ctx,
    viewer.cookie,
    await inviteMember(ctx, cookie, group.workspaceId, viewer.email, 'viewer'),
  )
  assert.equal((await renew(viewer.cookie)).status, 403)
  await resumeUpload(browser, platform, ticket, bytes, async () => uploadTicketOf(await renew(), 200))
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
  return {
    ctx,
    workbench,
    group,
    project,
    path,
    cookie,
    input,
    metadata,
    asset,
    version,
    bytes,
    viewer,
    browser,
  }
}

async function resumeUpload(
  browser: UploadBrowser,
  platform: PlatformFixture,
  ticket: UploadTicket,
  bytes: Buffer,
  renew: () => Promise<UploadTicket>,
) {
  const parts = splitParts(bytes, ticket.partSizeBytes)
  assert.equal(parts.length, ticket.partCount)
  assert.ok(parts.length > 1)
  const first = parts[0]!
  let active = ticket
  if (browser.bucket) {
    await rejectCorruptPart(browser, active.uploadGrant, first)
    active = await renew()
    assert.deepEqual(active.uploadedParts, [])
  }
  await put(browser, active.uploadGrant, 1, first)
  const receipt = [{ partNumber: 1, byteSize: first.length, sha256: sha256Hex(first) }]
  const renewed = await renew()
  assert.notEqual(renewed.uploadGrant.url, active.uploadGrant.url)
  assert.deepEqual(renewed.uploadedParts, receipt)
  await put(browser, active.uploadGrant, 2, parts[1]!, 403)
  await advanceGrantClock(platform)
  await put(browser, renewed.uploadGrant, 2, parts[1]!, 403)
  const resumed = await renew()
  assert.notEqual(resumed.uploadGrant.url, renewed.uploadGrant.url)
  assert.deepEqual(resumed.uploadedParts, receipt)
  for (let i = 1; i < parts.length; i++) await put(browser, resumed.uploadGrant, i + 1, parts[i]!)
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

async function leaveInterruptedUpload(scenario: UploadScenario) {
  const { ctx, group, project, input, bytes } = scenario
  const { ticket } = await startAssetUpload(ctx, group, project, input)
  const first = bytes.subarray(0, ticket.partSizeBytes)
  await put(scenario.browser, ticket.uploadGrant, 1, first)
}

async function checkViewerAccess(scenario: UploadScenario) {
  const { ctx, viewer, group, project, path, input, asset, version, bytes } = scenario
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
  const { ticket } = await startAssetUpload(ctx, group, project, { ...input, byteSize: replacement.length })
  const parts = splitParts(replacement, ticket.partSizeBytes)
  assert.equal(parts.length, ticket.partCount)
  for (const [index, part] of parts.entries())
    await put(scenario.browser, ticket.uploadGrant, index + 1, part)
  const completed = await completeAssetUpload(ctx, group, project, ticket.uploadId, {
    ...metadata,
    sha256: sha256Hex(replacement),
    assetId: asset.id,
  })
  const next = completed.body as UploadedAsset
  assert.ok(next.asset.id.startsWith('ast_'))
  assert.equal(next.asset.id, asset.id)
  assert.ok(next.version)
  assert.ok(next.reference)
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

for (const direct of [false, true]) {
  test(
    'ENG-COS 三台业务 HTTP 经 MP-002 ' + (direct ? '浏览器直传' : '代理上传') + '写入私有模拟桶并读回',
    { timeout: 180000 },
    async (t) => {
      const cleanup: CleanupStep[] = []
      t.after(() => closeResources(cleanup))
      const platform = await startPlatform(cleanup, direct)
      const { child, exited, origin } = platform
      const ctx = await startBusinessApi(cleanup, origin)
      const browser = await openFixture(cleanup, platform)
      const { page } = browser
      const { bytes, replacement } = await makeImages(page)
      for (const workbench of ['ic', 'cy', 'jm'] as const) {
        await t.test(workbench, async (step) => {
          const scenario = await uploadAndConfirm(ctx, browser, workbench, bytes, platform)
          await checkPreviewAndRange(page, scenario, platform)
          await checkViewerAccess(scenario)
          await checkReplacementAndDeletion(scenario, replacement)
          await leaveInterruptedUpload(scenario)
          if (direct) step.diagnostic('COS OPTIONS 204 × ' + browser.checkPreflights())
        })
      }
      const summary: Promise<unknown[]> = once(child, 'message')
      child.send('verify')
      const result = (await Promise.race([summary, exited]))[0] as {
        cleanedUploads: number
        remaining: number
      }
      assert.deepEqual(result, {
        objects: 6,
        scopes: 3,
        interruptedFiles: 3,
        cleanedUploads: 3,
        files: 0,
        remaining: 0,
      })
      if (direct && process.env.ENG_COS_SCREENSHOT)
        await captureEvidence(
          browser,
          result.cleanedUploads,
          result.remaining,
          process.env.ENG_COS_SCREENSHOT,
        )
    },
  )
}
