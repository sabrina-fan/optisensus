import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { permissionApiRequest, assignMemberByEmail, createProject } from './permissions-web-api.mts'
import { startEditorRuntime, closeParts, uploadCyAsset, generateProxyBytes } from './editor-web-infra.mts'
import type { prepareWebPermissions } from './permissions-web-setup.mts'
export async function services() {
  const runtime = await startEditorRuntime({ partSizeBytes: 65536, models: true })
  return {
    apiBase: runtime.api.base,
    webBase: runtime.web.base,
    platformUrl: runtime.gateway.url,
    assets: runtime.platform,
    simulator: runtime.simulator,
    modelSimulator: runtime.modelsSimulator!,
    blocked: [] as string[],
    close: () => closeParts(runtime),
  }
}
export type WebServices = Awaited<ReturnType<typeof services>>
export type Bench = 'ic' | 'cy' | 'jm'
export type Accounts = Awaited<ReturnType<typeof prepareWebPermissions>>
const title = '彩色测试片'
export function scope(workspace: string, bench: Bench) {
  return '/v1/workbench/workspaces/' + workspace + '/workbenches/' + bench
}
export async function seed(s: WebServices, data: Accounts) {
  const cookie = data.accounts.multi.cookie
  const projectId = data.projects.multiCy.id
  const asset = await uploadCyAsset(s.apiBase, cookie, data.workspaces.multi, projectId, {
    bytes: await generateProxyBytes({ width: 160, height: 288, fps: 30 }),
    fileName: 'picker.mp4',
    name: title,
    category: 'video',
    purpose: 'source',
    contentType: 'video/mp4',
  })
  const catalog = scope(data.workspaces.multi, 'cy') + '/asset-catalog'
  const saved = await permissionApiRequest(s.apiBase, catalog + '/entries', {
    cookie,
    method: 'POST',
    body: { requestId: randomUUID(), projectId, assetId: asset.assetId, version: asset.versionId, title },
  })
  expect(saved.status, saved.text).toBe(201)
  const entry = saved.body.entry as { id: string; version: string }
  expect(entry.version).toBe(asset.versionId)
  return { catalog, cookie, asset, entry }
}
export type Copy = { assetId: string; version: string }
export async function rejectGeneration(
  s: WebServices,
  cookie: string,
  project: string,
  copy: Copy,
  sha256: string,
) {
  const post = (path: string, body: unknown) =>
    permissionApiRequest(s.apiBase, path, { cookie, method: 'POST', body })
  const tasks = project + '/jm/tasks'
  const result = await post(tasks, {
    name: '权限复核',
    kind: 'narration',
    script: '合成口播文案',
    speed: 1,
    budget: 100,
  })
  expect(result.status, result.text).toBe(201)
  const task = result.body.task as { id: string; version: number }
  const path = tasks + '/' + task.id
  const snapshot = async () => {
    const refs = await permissionApiRequest(s.apiBase, path + '/references', { cookie })
    const generation = await permissionApiRequest(s.apiBase, path + '/generation', { cookie })
    expect([refs.status, generation.status]).toEqual([200, 200])
    return { refs: refs.body, generation: generation.body, operations: s.modelSimulator.operations.length }
  }
  const before = await snapshot()
  const expectedVersion = task.version
  const person = path + '/references/person'
  const denied = await post(person + '/attach', { expectedVersion, platformVersionId: copy.version })
  expect(denied.status, denied.text).toBe(403)
  expect(denied.body.code).toBe('JM_AUTHORIZATION_DENIED')
  const upload = await post(person + '/uploads/' + copy.assetId + '/complete', { expectedVersion, sha256 })
  expect(upload.body.code, upload.text).toBe('JM_UPLOAD_NOT_FOUND')
  const attempted = await post(path + '/generation/submit', {
    segmentIndex: 1,
    expectedVersion,
    idempotencyKey: randomUUID(),
    platformVersionId: copy.version,
    assetId: copy.assetId,
  })
  expect([400, 403]).toContain(attempted.status)
  expect(await snapshot()).toEqual(before)
}
export async function checkCanvasTargets(s: WebServices, data: Accounts, entryId: string) {
  const { apiBase } = s
  const { cookie, email } = data.accounts.multi
  const workspace = data.workspaces.multi
  const base = scope(workspace, 'ic')
  const projectId = data.projects.multiIc.id
  const create = await permissionApiRequest(apiBase, base + '/canvases', {
    method: 'POST',
    cookie,
    body: { name: '画布权限' },
  })
  expect(create.status, create.text).toBe(201)
  const canvas = create.body.canvas as { id: string }
  const select = (space: string, target: string) =>
    permissionApiRequest(apiBase, scope(space, 'ic') + '/asset-catalog/' + entryId + '/select', {
      cookie,
      method: 'POST',
      body: { requestId: randomUUID(), purpose: 'reference', projectId: target },
    })
  const invalid = await select(workspace, canvas.id)
  expect([403, 404]).toContain(invalid.status)
  await assignMemberByEmail(apiBase, data.workspaces.ic, email, 'viewer')
  const readonly = await select(data.workspaces.ic, data.projects.ic.id)
  expect(readonly.status, readonly.text).toBe(403)
  const other = await createProject(apiBase, cookie, workspace, 'ic', '隔离项目')
  const picked = await select(workspace, projectId)
  expect(picked.status, picked.text).toBe(201)
  const copy = picked.body as Copy
  const grant = (target: string) =>
    permissionApiRequest(
      apiBase,
      base + '/projects/' + target + '/assets/' + copy.assetId + '/versions/' + copy.version + '/read-grants',
      { cookie, method: 'POST', body: { purpose: 'preview' } },
    )
  expect((await grant(projectId)).status).toBe(201)
  for (const target of [other.id, canvas.id]) {
    const rejected = await grant(target)
    expect([403, 404]).toContain(rejected.status)
    expect(rejected.body).not.toHaveProperty('grant')
  }
}
export async function publish(s: WebServices, data: Accounts) {
  const source = await seed(s, data)
  const { catalog, entry, cookie } = source
  const response = await permissionApiRequest(s.apiBase, catalog + '/' + entry.id + '/publish', {
    method: 'POST',
    cookie,
    body: {
      requestId: randomUUID(),
      version: entry.version,
      title,
      description: '仅限项目参考',
      declareRights: true,
      download: true,
    },
  })
  expect(response.status, response.text).toBe(201)
  const published = response.body.entry as { id: string; version: string }
  expect(published.version).toEqual(entry.version)
  expect(published.id).toMatch(/^pub_/u)
  return { ...source, id: published.id }
}
