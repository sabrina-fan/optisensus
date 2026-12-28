import { seededOpeningId } from './qa-load-pricing.mts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { requireWorkerKeys } from '../../../../tools/dev/integration/batch-state.mts'
import { executionSnapshot } from '../../../../tools/dev/integration/identity-verify-context.mts'
import {
  getExecution,
  tokenFor,
  expectStatus,
} from '../../../../tools/dev/integration/identity-verify-http.mts'
import { bearer, requestJson } from '../../../../tools/dev/integration/platform-http.mts'
import { uploadNewAsset, requestReadGrant } from './assets-http-flow.mts'
import { ffmpeg } from './book-studio-reference-film.mts'
import { createNamedProject, type SyntheticGroup } from './projects-http-flow.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import { jpegBody } from './tasks-http-harness.mts'

export async function identity(
  env: QaLoadEnvironment,
  workbench: SyntheticGroup['workbench'],
  key: SyntheticGroup['workbench'] | 'multi' = workbench,
): Promise<SyntheticGroup> {
  const scope = env.context.state.scopes.find((s) => s.identityKey === key && s.workbench === workbench)
  assert.ok(scope)
  const { email, userId, workspaceId, ownerNamespace: namespace } = scope
  const { client } = env.ctx
  const login = await client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password: env.context.secrets.identityPasswords[key] },
  })
  assert.equal(login.status, 200)
  return {
    workspaceId,
    namespace,
    workbench,
    account: { email, userId, cookie: client.sessionFrom(login).cookie },
  }
}

function platform(env: QaLoadEnvironment, group: SyntheticGroup) {
  const { manifest, runtimeSecrets, secrets } = env.context
  const target = {
    manifest,
    runtimeSecrets,
    workerPrivateKeys: requireWorkerKeys(secrets),
    runId: env.runId,
    platformBaseUrl: env.urls.platformApi,
  }
  const actorId = group.account.userId
  const namespace = group.namespace
  const token = () => tokenFor(target, 'primary', namespace, { actorId })
  return {
    async execution(id: string) {
      const response = await getExecution(target, 'primary', namespace, id, { actorId, token: token() })
      return executionSnapshot(response, '中台取帧任务')
    },
    async probe(assetVersionId: string, source: Record<string, unknown>) {
      const { primary, environment, tenantId } = manifest.identity
      const context = {
        clientId: primary.clientId,
        environment,
        tenantId,
        namespace,
        actorId,
        traceId: randomUUID(),
      }
      const result = await requestJson(env.urls.platformApi + '/v3/media/probe', {
        method: 'POST',
        headers: bearer(token()),
        bodyJson: { contractVersion: '0.3.0', context, assetVersionId, source },
      })
      expectStatus('中台 Worker 探测合成视频', result.status, 200, result.json)
      assert.partialDeepStrictEqual(result.json, {
        assetVersionId,
        width: 160,
        height: 90,
        videoCodec: 'h264',
      })
    },
  }
}

export async function fixture(env: QaLoadEnvironment, group: SyntheticGroup) {
  const project = await createNamedProject(env.ctx, group, '人民币预留')
  const bytes = ffmpeg([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=160x90:rate=10:duration=2',
    '-c:v',
    'libx264',
    '-movflags',
    'frag_keyframe+empty_moov',
    '-f',
    'mp4',
  ])
  const video = await uploadNewAsset(env.ctx, group, project, {
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    bytes,
    name: '合成视频',
    category: 'video',
    purpose: 'source',
  })
  const { versionId, byteSize, sha256 } = video.version
  const source = { sha256, byteSize, objectVersion: versionId }
  const read = await requestReadGrant(env.ctx, group, project, video.asset.id, versionId, 'transfer')
  assert.equal(read.status, 201)
  const { url, expiresAt } = (read.body as { grant: { url: string; expiresAt: string } }).grant
  assert.equal(new URL(url).hostname, '127.0.0.1')
  const runtime = platform(env, group)
  await runtime.probe(versionId, { ...source, url, expiresAt, role: 'source' })
  const base = '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/' + group.workbench
  return {
    group,
    entitlementId: seededOpeningId(env.context, group),
    versionId,
    execution: (id: string) => runtime.execution(id),
    tasks: '/projects/' + project.id + '/tasks',
    input: (taskKind: string) =>
      jpegBody('reserve-' + taskKind, {
        taskKind,
        source: {
          ...source,
          assetId: video.asset.id,
          versionId,
          width: 160,
          height: 90,
          authorizationExpiresAt: expiresAt,
        },
      }),
    request: (path: string, method = 'GET', body?: unknown, cookie = group.account.cookie) =>
      env.ctx.client.request(base + path, { cookie, method, ...(body === undefined ? {} : { body }) }),
  }
}

export type Fixture = Awaited<ReturnType<typeof fixture>>
