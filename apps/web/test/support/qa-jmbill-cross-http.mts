import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { syntheticClip } from '../../../api/test/support/jm-014-composition-media.mts'
import type { JmTaskView, JmUploadView } from '../../../api/test/support/jm-http-types.mts'
import { budgetEntitlementId } from './model-budget-web-api.mts'
import { ensureModelProfile } from './qa-cy-local-stack-platform.mts'
import type { LocalStack } from './qa-cy-local-stack.mts'
import { ensurePlatformAdminSession } from './platform-admin-web.ts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
} from './permissions-web-api.mts'

export const digest = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')
const profile = {
  profileKey: 'jm-' + randomBytes(6).toString('hex'),
  purpose: 'video.generate',
  modelId: 'qa-video',
  parameters: {
    prompt: { type: 'string', required: true, maxLength: 4000 },
    durationSec: { type: 'integer', required: true, min: 4, max: 30 },
    draft: { type: 'boolean' },
    omniReferenceTaskType: { type: 'enum', enum: ['reference'] },
  },
  generation: {
    kinds: ['video'],
    aspectRatios: ['9:16'],
    resolutions: ['480p', '720p'],
    maxCount: 1,
    referenceRoles: ['reference', 'audio_reference'],
    maxReferences: 2,
    workflows: [],
  },
}

function business(apiBase: string, cookie: string, workspaceId: string) {
  const base = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/jm'
  return async (path: string, body?: unknown, status = 200, method = body === undefined ? 'GET' : 'POST') => {
    const res = await permissionApiRequest(apiBase, base + path, { cookie, method, body })
    assert.equal(
      res.status,
      status,
      method + ' ' + path + ' ' + String(res.body.code) + ' ' + String(res.body.message),
    )
    return res.body
  }
}
type Request = ReturnType<typeof business>

async function upload(request: Request, origin: string, library: string, role: string, bytes: Buffer) {
  const path = library + '/uploads'
  const [fileName, contentType] =
    role === 'person' ? ['person.mp4', 'video/mp4'] : ['voice.mp3', 'audio/mpeg']
  const { upload: ticket } = (await request(
    path,
    { role, fileName, contentType, byteSize: bytes.length },
    201,
  )) as { upload: JmUploadView }
  assert.ok(ticket.uploadGrant)
  assert.equal(ticket.partCount, 1)
  const url = new URL(ticket.uploadGrant.url)
  assert.equal(url.origin, origin)
  url.searchParams.set('partNumber', '1')
  const put = await fetch(url, {
    method: 'PUT',
    headers: { 'content-type': ticket.contentType },
    body: new Uint8Array(bytes),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  assert.equal(put.status, 200)
  await request(path + '/' + ticket.uploadId + '/complete', { sha256: digest(bytes) }, 201)
}

async function materials(request: Request, origin: string) {
  const makeLibrary = async (name: string) => {
    const { library } = (await request(
      '/jm/library',
      {
        name,
        purpose: 'narration',
        authorization: { allowedProjects: 'all', externalTransmission: true, validUntil: null },
      },
      201,
    )) as { library: { id: string } }
    return library.id
  }
  const libraryId = await makeLibrary('参考')
  const path = '/jm/library/' + libraryId
  const voice = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=5', '-f', 'mp3', 'pipe:1'],
    { timeout: 10000 },
  )
  const person = syntheticClip({ color: 'red', seconds: 5 })
  await upload(request, origin, path, 'person', person)
  await upload(request, origin, path, 'voice', voice)
  // HTTP 供应商返回已有平台版本。另存一段不同颜色的合成回片，避免误用输入版本。
  const output = '/jm/library/' + (await makeLibrary('合成回片'))
  const clip = syntheticClip({ color: 'blue', seconds: 8 })
  await upload(request, origin, output, 'person', clip)
  const { grant } = (await request(output + '/media/person/read-grants', {})) as {
    grant: { versionId: string }
  }
  assert.ok(grant.versionId)
  const artifact = {
    index: 0,
    platformVersionId: grant.versionId,
    digest: digest(clip),
    mediaType: 'video/mp4',
    byteSize: clip.length,
    width: 720,
    height: 1280,
    durationMs: 8000,
  }
  return { libraryId, artifact, person: digest(person), voice: digest(voice) }
}

async function createTask(request: Request, project: string, libraryId: string) {
  const segments = [
    { text: '欢迎。欢迎。', duration: 8 },
    { text: '好。', duration: 8 },
  ]
  const tasks = '/projects/' + project + '/jm/tasks'
  const { task } = (await request(
    tasks,
    {
      name: '离线口播',
      kind: 'narration',
      script: '欢迎。欢迎。\n好。',
      scene: '安静的米色客厅',
      speed: 4,
      budget: 5000,
      segments,
      modelProfileKey: profile.profileKey,
      modelParameters: { prompt: '合成默认提示', durationSec: 8 },
    },
    201,
  )) as { task: JmTaskView }
  const path = tasks + '/' + task.id
  const applied = (await request(path + '/apply-library', { libraryId })) as { task: JmTaskView }
  await request(
    path + '/prompts',
    { expectedVersion: applied.task.version, wardrobe: '白衬衣。', shooting_mode: 'tripod', edits: [] },
    200,
    'PUT',
  )
  return path
}

export async function setup(stack: LocalStack, label: string) {
  const { apiBase } = stack
  await ensurePlatformAdminSession(apiBase, stack.secrets.adminToken)
  const account = await createSessionAccount(apiBase, label + '@example.test', '甲')
  const workspace = await createWorkspace(apiBase, account.email, '即梦验收')
  const { cookie, userId } = account
  const namespace = await grantEntitlement(apiBase, cookie, workspace, 'jm')
  const project = await createProject(apiBase, cookie, workspace, 'jm', '合成口播')
  const request = business(apiBase, cookie, workspace)
  const model = profile.modelId
  const unit = 'provider_fee_micros'
  const entitlementId = await budgetEntitlementId(apiBase, cookie, workspace, 'jm')
  await request('/usage/budgets', { entitlementId, userId, model, unit, limitAmount: 10000 }, 200, 'PUT')
  for (const resolution of ['720p', '480p']) {
    await request(
      '/usage/pricing-rules',
      {
        entitlementId,
        taskKind: 'jm_video_' + resolution,
        operation: profile.purpose,
        model,
        terms: [{ unit, estimateAmount: 100, multiplierNumerator: 1, multiplierDenominator: 1 }],
      },
      201,
    )
  }
  const media = await materials(request, stack.tlsProxyBase)
  await ensureModelProfile(stack.modelAdmin, profile, stack.providerBase)
  const path = await createTask(request, project.id, media.libraryId)
  const task = async () => (await request(path)).task as JmTaskView
  return { request, path, task, namespace, userId, ...media }
}
