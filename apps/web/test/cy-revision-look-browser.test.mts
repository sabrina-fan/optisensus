import { resolve } from 'node:path'
import { root } from './support/identity-fixtures.mts'
import { uploadCyAsset } from './support/editor-web-infra.mts'
import { createProject } from './support/permissions-web-api.mts'
import { generateEditorSource } from './support/editor-web-media.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium, expect, type Page } from '@playwright/test'
import { build } from 'vite'
import { blockExternal } from './support/identity-web-support.mts'
import {
  apiJson,
  createApprovedEditFlow,
  chromiumPathForTests,
  startEditRevisionWebServices,
} from './support/cy-007-edit-revision-web-services.mts'

const dir = fileURLToPath(new URL('../../../.cache/revision/', import.meta.url))
async function html(page: Page, origin: string, query: string) {
  const entry = fileURLToPath(new URL('../lib/business-api/cy.ts', import.meta.url))
  const bundle = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, formats: ['es'], fileName: () => 'cy.js' } },
  })
  for (const output of Array.isArray(bundle) ? bundle : [bundle]) {
    if (!('output' in output)) continue
    for (const item of output.output)
      if (item.type === 'chunk')
        await page.route(origin + '/' + item.fileName, (r) =>
          r.fulfill({ contentType: 'text/javascript', body: item.code }),
        )
  }
  const body = await readFile(new URL('./support/cy-revision-look.html', import.meta.url), 'utf8')
  await page.route(origin + '/cy-revision-look.html?*', (r) =>
    r.fulfill({ contentType: 'text/html; charset=utf-8', body }),
  )
  await page.goto(origin + '/cy-revision-look.html?' + query)
  const input = page.getByRole('textbox')
  await input.fill('全段放大字幕')
  await page.getByRole('button').click()
  await expect(page.locator('output')).toContainText('没有可调整的字幕', { timeout: 15000 })
  await input.fill('全段改为暖白配色')
  const keys: string[] = []
  await page.route('**/patches/generate', async (route) => {
    const key = (route.request().postDataJSON() as { idempotencyKey: string }).idempotencyKey
    keys.push(key)
    if (keys.length > 1) return route.fallback()
    const response = await route.fetch()
    assert.ok(response.ok())
    await route.abort('failed')
  })
  await page.getByRole('button').dblclick()
  await expect(page.locator('output')).toContainText('Failed to fetch')
  await page.getByRole('button').click()
  await expect(page.locator('output')).toContainText('暖白', { timeout: 15000 })
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
  await page.reload()
  await expect(page.locator('output')).toContainText('当前 R1')
  await expect(page.locator('output')).toContainText('全段配色')
  await page.screenshot({ path: dir + 'html.png' })
}

test('CY-REVISION-LOOK 独立 HTML 与正式改片页共用样片、补丁与撤销历史', { timeout: 265000 }, async () => {
  await mkdir(dir, { recursive: true })
  const s = await startEditRevisionWebServices(false, false, ({ target, template, asset }) =>
    verifyEditorLook(target, template, asset),
  )
  const browser = await chromium.launch({ executablePath: chromiumPathForTests() })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } })
    page.setDefaultTimeout(15000)
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platformOrigin, new URL(s.apiBase).origin])
    page.on('pageerror', (error) => console.error(error.message))
    await page.goto(s.webBase + '/login', { waitUntil: 'networkidle' })
    await page.getByTestId('login-email').fill(s.email)
    await page.getByTestId('login-password').fill(s.password)
    await page.getByTestId('login-submit').click()
    await expect(page).toHaveURL(/\/workbench$/u)
    const query = new URLSearchParams({
      workspaceId: s.workspaceId,
      projectId: s.projectId,
      editId: s.editId,
    }).toString()
    await html(page, s.webBase, query)
    await page.goto(s.webBase + '/workbench/cy/projects/' + s.projectId + '/revisions?' + query)
    await expect(page.getByTestId('rev-patch-card')).toHaveCount(1, { timeout: 30000 })
    await expect(page.getByTestId('rev-patch-diff')).toContainText('暖白')
    const warm = page.getByRole('button', { name: '暖白', exact: true })
    await expect(warm).toBeVisible()
    await warm.click()
    await expect(page.getByTestId('rev-patch-prompt-input')).toHaveValue('全段改为暖白配色')
    await page.getByTestId('rev-patch-panel').screenshot({ path: dir + 'react.png' })
    await page.getByTestId('rev-patch-apply-button').click()
    await expect(page.getByTestId('rev-active-target')).toContainText('R2', { timeout: 30000 })
    await page.reload()
    await expect(page.getByTestId('rev-active-target')).toContainText('R2')
    await page.getByTestId('rev-undo-reason-input').fill('恢复样片')
    await page.getByTestId('rev-undo-button').click()
    await expect(page.getByTestId('rev-active-target')).toContainText('R3', { timeout: 30000 })
    assert.deepEqual(blocked, [])
  } finally {
    await browser.close()
    await s.close()
  }
})

type LookTarget = { apiBase: string; cookie: string; workspaceId: string; projectId: string }
async function sharedArt(target: LookTarget, project: string) {
  const { apiBase, cookie, workspaceId } = target
  const home = await createProject(apiBase, cookie, workspaceId, 'cy', '插画来源')
  const { assetId, versionId } = await uploadCyAsset(apiBase, cookie, workspaceId, home.id, {
    bytes: await readFile(resolve(root, 'apps/web/public/ic-013/fixtures/project/rounded.png')),
    fileName: 'layer.png',
    name: '专属场景插画',
    category: 'image',
    purpose: 'reference',
    contentType: 'image/png',
  })
  const path = project + '/assets/' + assetId + '/references'
  const grant = await apiJson(path, cookie, 'POST', {})
  return {
    slot: { assetId, versionId, nodeId: 'scene-art', instance: 'main', fromFrame: 1, toFrame: 18 },
    revoke: () => apiJson(path + '/' + (grant.reference as { id: string }).id, cookie, 'DELETE'),
  }
}
async function createLookProject(target: LookTarget, project: string) {
  const { apiBase, cookie, workspaceId, projectId } = target
  const video = await uploadCyAsset(apiBase, cookie, workspaceId, projectId, {
    bytes: await generateEditorSource(320, 180, 10),
    fileName: 'original.mp4',
    contentType: 'video/mp4',
    name: '带原声的合成短片',
    category: 'video',
    purpose: 'source',
  })
  const subtitles = [{ fromFrame: 0, toFrame: 18, text: '合成字幕' }]
  await apiJson(project + '/editor/init', cookie, 'POST', {
    source: { assetId: video.assetId, versionId: video.versionId },
    width: 320,
    height: 180,
    fps: 10,
    frameCount: 20,
    subtitles,
  })
  const art = await sharedArt(target, project)
  await apiJson(project + '/editor/revisions', cookie, 'POST', {
    expectedRevision: 0,
    subtitles,
    replacements: [art.slot],
  })
  return art
}

async function verifyEditorLook(
  target: LookTarget,
  template: { templateId: string; version: number },
  asset: { assetId: string; versionId: string },
) {
  const { apiBase, cookie, workspaceId, projectId } = target
  const project =
    apiBase + '/v1/workbench/workspaces/' + workspaceId + '/workbenches/cy/projects/' + projectId
  const art = await createLookProject(target, project)
  const snapshots = project + '/animations/snapshots'
  const input = { template, asset, output: { width: 320, height: 180, fps: 10, frames: 20 } }
  await assert.rejects(apiJson(snapshots, cookie, 'POST', { ...input, look: { editorRevision: 0 } }), /404/)
  const created = await apiJson(snapshots, cookie, 'POST', { ...input, look: { editorRevision: 1 } })
  const snapshot = created.snapshot as { snapshotId: string }
  const path = snapshots + '/' + snapshot.snapshotId
  const first = await renderBoth(path, cookie)
  const pending = await verifyLookChanges(target, project, snapshot.snapshotId, template)
  const saved = await pending.apply()
  assert.equal(saved.appliedRevision, 2)
  await assert.rejects(pending.apply(), /409/)
  const current = await pending.read()
  assert.equal(current.currentRevision.revision, 2)
  const rendered = await apiJson(
    snapshots + '/' + current.currentRevision.animationSnapshotId + '/render',
    cookie,
    'POST',
    {},
  )
  assert.notEqual((rendered.render as { outputSha256: string }).outputSha256, first.outputSha256)
  const other = await apiJson(snapshots, cookie, 'POST', { ...input, look: { editorRevision: 1 } })
  const second = await verifyLookChanges(
    target,
    project,
    (other.snapshot as { snapshotId: string }).snapshotId,
    template,
  )
  await art.revoke()
  await assert.rejects(second.apply(), /409/)
  assert.equal((await second.read()).currentRevision.revision, 1)
  await assert.rejects(apiJson(path + '/render', cookie, 'POST', {}), /404/)
  await assert.rejects(apiJson(snapshots, cookie, 'POST', { ...input, look: { editorRevision: 1 } }), /404/)
}

async function verifyLookChanges(
  target: LookTarget,
  project: string,
  snapshotId: string,
  template: { templateId: string; version: number },
) {
  const editId = await createApprovedEditFlow(target, snapshotId, false, false)
  const base = project + '/edits/' + editId
  const { cookie } = target
  const read = async () =>
    (await apiJson(base + '/revisions', cookie, 'GET')).workspace as {
      edit: { version: number }
      currentRevision: { revision: number; animationSnapshotId: string }
      patches: { id: string; operations: { op: string }[] }[]
    }
  const first = await read()
  const versions = {
    expectedRevision: first.currentRevision.revision,
    expectedFlowVersion: first.edit.version,
  }
  const generate = (prompt: string, idempotencyKey: string) =>
    apiJson(base + '/patches/generate', cookie, 'POST', {
      ...versions,
      templateId: template.templateId,
      templateVersion: template.version,
      annotationIds: [],
      profileKey: 'recipe-patch-default',
      prompt,
      idempotencyKey,
    })
  await assert.rejects(generate('全段改为暖白配色', 'look-final-forbidden'), /422/)
  const [a, b] = await Promise.all([
    generate('全段放大字幕', 'look-caption'),
    generate('全段放大字幕', 'look-caption'),
  ])
  assert.ok(a.patchId)
  assert.equal(a.patchId, b.patchId)
  const next = await read()
  assert.equal(next.patches.length, 1)
  await generate('全段加快已有动效', 'look-motion')
  await generate('只隐藏 scene-art / main 第 2–18 帧 的独立插画', 'look-hide')
  const pending = await read()
  assert.equal(pending.patches.length, 3)
  const hide = pending.patches.find((p) => p.operations.some((op) => op.op === 'hide_illustration'))
  assert.ok(hide)
  return { read, apply: () => apiJson(base + '/patches/' + hide.id + '/apply', cookie, 'POST', versions) }
}

async function renderBoth(path: string, cookie: string) {
  const preview = await apiJson(path + '/preview', cookie, 'POST', {})
  const final = await apiJson(path + '/render', cookie, 'POST', {})
  const first = preview.render as {
    outputSha256: string
    output: { frames: number; audio: { mode: string } }
  }
  assert.equal(first.output.frames, 20)
  assert.equal(first.output.audio.mode, 'source')
  assert.equal(first.outputSha256, (final.render as { outputSha256: string }).outputSha256)
  return first
}
