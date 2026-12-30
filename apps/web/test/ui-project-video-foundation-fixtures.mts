import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Route } from '@playwright/test'
import {
  applyVideoSubmitFailure,
  applyVideoSubmitResult,
  createSubmittingTask,
} from '../lib/video-generation-tasks.ts'
import type { ModelInvocation } from '../lib/model-settings-model.ts'
import type { VideoFee } from '../lib/video-price.ts'
import type { VideoTaskRecord } from '../lib/video-generation-types.ts'
import { fullCapabilities, invocation, submitResult } from './support/video-generation-fixtures.mts'

export const harnessDir = resolve('../../.cache/project-video-foundation-1229/harness')
export const origin = 'http://127.0.0.1:37823'
const profileKey = 'new-video'
const modelId = 'demo'
export const configVersion = 4
const successConfirmation = 'b'.repeat(64)
export const unknownFee: VideoFee = {
  source: 'unknown',
  priceVersion: 'foundation-fee-v1',
  estimate: null,
  gross: null,
  refunded: 0,
  net: null,
  review: null,
}

export type Scope = {
  workspaceId: string
  projectId: string
  workbench: 'ic' | 'cy'
  canWrite: boolean
  storageScope: string
}

export type RequestContext = {
  workspaceId: string
  projectId?: string
  workbench: 'ic' | 'cy'
  body: Record<string, unknown>
  url: URL
}

export type Stub = (context: RequestContext) => unknown

export type FixtureHandlers = {
  historyRoute?: (route: Route, url: URL) => Promise<void>
  capabilities?: Stub
  assets?: Stub
  systemPrompts?: Stub
  preflight?: Stub
  quote?: Stub
  submit?: Stub
  orders?: Stub
  collect?: Stub
  recover?: Stub
  readGrant?: Stub
}

export type Traffic = {
  capabilities: RequestContext[]
  assets: RequestContext[]
  preflights: RequestContext[]
  quotes: RequestContext[]
  submits: RequestContext[]
  orders: RequestContext[]
  collects: RequestContext[]
  recovers: RequestContext[]
  readGrants: RequestContext[]
  media: string[]
  blocked: string[]
  downloads: number
}

export function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

export function prepareHarness() {
  mkdirSync(harnessDir, { recursive: true })
  writeFileSync(
    resolve(harnessDir, 'index.html'),
    '<meta charset="utf-8"><div id="root"></div><script type="module" src="/main.tsx"></script>',
  )
  writeFileSync(resolve(harnessDir, 'vite.config.mjs'), "export default {oxc:{jsx:{runtime:'automatic'}}}")
  writeFileSync(
    resolve(harnessDir, 'main.tsx'),
    `
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../apps/web/node_modules/@optisensus/ui/src/tokens.css'
import '../../../apps/web/node_modules/@optisensus/ui/src/styles.css'
import '../../../apps/web/app/globals.css'
import { ImageCreationWorkbench } from '../../../apps/web/app/ic-007/image/ImageCreationWorkbench.tsx'
import { VideoWorkspace } from '../../../apps/web/app/workbench/[workbench]/projects/[projectId]/video/VideoWorkspace.tsx'

const initial = { workspaceId: 'ws-a', projectId: 'p-a', workbench: 'ic', canWrite: true, storageScope: 'account-a' }
function Harness() {
  const [scope, setScope] = useState(initial)
  useEffect(() => {
    window.__videoHarness = {
      setScope: (next) => setScope((current) => ({ ...current, ...next })),
    }
  }, [])
  if(location.search === '?image') return <ImageCreationWorkbench accountId={scope.storageScope} workspaces={[{
    id:scope.workspaceId, name:'合成空间',canWrite:true,role:'member',
    storageScope:JSON.stringify([scope.storageScope,scope.workspaceId,'opening'])
  }]} />
  return <VideoWorkspace {...scope} />
}
createRoot(document.getElementById('root')).render(<Harness />)
`,
  )
  execFileSync('../../node_modules/.bin/vite', ['build', harnessDir], { timeout: 30_000, stdio: 'pipe' })
}

function profilePayload(context: RequestContext, label = `合成模型 ${context.workspaceId}`) {
  const roles = ['reference', 'first_frame', 'last_frame', 'video_reference']
  return {
    ...fullCapabilities({
      profileKey,
      displayName: label,
      provider: 'fixture',
      modelId,
      configVersion,
      capabilities: [
        'generation.video',
        ...roles.map((role) => `generation.role.${role}`),
        'generation.max_references.2',
        'generation.max_count.1',
      ],
      parameters: {
        prompt: { type: 'string' as const, required: true, minLength: 1, maxLength: 400 },
        durationSec: { type: 'integer' as const, required: false, min: -1, max: 30, default: 5 },
      },
    }),
    generation: {
      kinds: ['video'],
      maxCount: 1,
      maxReferences: 2,
      referenceRoles: roles,
      aspectRatios: ['adaptive', '9:16'],
      resolutions: ['480p', '720p'],
      workflows: [],
    },
  }
}

export function capabilitiesPayload(context: RequestContext, label?: string) {
  return { status: 'ok', profiles: [profilePayload(context, label)] }
}

export function assetsPayload(context: RequestContext) {
  const projectId = context.projectId ?? 'p-a'
  return {
    status: 'ok',
    assets: [
      {
        id: `${projectId}-asset`,
        name: `${projectId} 项目素材`,
        category: 'image',
        status: 'active',
        currentVersion: {
          versionId: `v-${projectId}`,
          versionNumber: 1,
          contentType: 'image/png',
          byteSize: 123,
          fileName: `${projectId}.png`,
          sha256: 'a'.repeat(64),
        },
      },
    ],
  }
}

export function promptsPayload() {
  return {
    status: 'ok',
    systemPrompts: { image: '', text: '', video: '统一', workflow: '', workflowAgent: '' },
  }
}

export function preflightPayload(context: RequestContext, version = configVersion) {
  const body = context.body
  return {
    status: 'ok',
    preflight: {
      profileKey: body.profileKey,
      configVersion: version,
      kind: body.kind,
      count: body.count,
      ...(typeof body.aspectRatio === 'string' ? { aspectRatio: body.aspectRatio } : {}),
      ...(typeof body.resolution === 'string' ? { resolution: body.resolution } : {}),
      parameters: body.parameters,
      references: body.references ?? [],
    },
  }
}

export function quotePayload() {
  return {
    status: 'ok',
    quote: {
      source: 'provider',
      priceVersion: 'foundation-price-v1',
      estimate: 80,
      available: 1_000_000,
      confirmation: successConfirmation,
    },
  }
}

function invocationFor(status: ModelInvocation['status'], invocationId: string) {
  return invocation({
    invocationId,
    status,
    profileKey,
    configVersion,
    provider: 'fixture',
    modelId,
    parameters: { prompt: '合成镜头' },
    ...(status === 'succeeded' ? {} : { usage: null, completedAt: null }),
  })
}

export function resultPayload(input: {
  status?: 'pending' | 'succeeded'
  invocationId?: string
  fee?: VideoFee
}) {
  const status = input.status ?? 'succeeded'
  const result = submitResult({
    invocation: invocationFor(status, input.invocationId ?? 'inv-foundation'),
    ...(status === 'succeeded' ? {} : { generation: null, registered: [] }),
    ...(input.fee ? { fee: input.fee } : {}),
  })
  return { status: 'ok', ...result }
}

export function grantPayload(input: { purpose: string; versionId: string; url: string }) {
  return {
    status: 'ok',
    grant: {
      url: origin + input.url,
      method: 'GET',
      expiresAt: '2099-01-01T00:00:00.000Z',
      purpose: input.purpose,
      versionId: input.versionId,
    },
  }
}

function taskRequest(idempotencyKey: string, prompt = '合成任务') {
  return {
    purpose: 'media.generate' as const,
    profileKey,
    idempotencyKey,
    parameters: { prompt: `统一\n\n${prompt}`, durationSec: 5, aspectRatio: 'adaptive' },
    kind: 'video' as const,
    count: 1,
    aspectRatio: 'adaptive',
    resolution: '480p',
    references: [],
    expectedModel: { modelId, configVersion },
  }
}

export function pendingTask() {
  const now = '2026-12-29T00:00:00.000Z'
  const created = createSubmittingTask({
    provider: 'fixture',
    profileDisplayName: '合成模型 ws-a',
    now,
    request: taskRequest('vid-foundation-collect'),
  })
  return applyVideoSubmitResult(
    created,
    submitResult({
      invocation: invocationFor('pending', 'inv-foundation-collect'),
      generation: null,
      registered: [],
    }),
    now,
  )
}

export function succeededTask() {
  const now = '2026-12-29T00:00:00.000Z'
  const created = createSubmittingTask({
    provider: 'fixture',
    profileDisplayName: '合成模型 ws-a',
    now,
    request: taskRequest('vid-foundation-result'),
  })
  return applyVideoSubmitResult(
    created,
    submitResult({ invocation: invocationFor('succeeded', 'inv-foundation-result') }),
    now,
  )
}

export function recoveringTask() {
  const now = '2026-12-29T00:00:00.000Z'
  const created = createSubmittingTask({
    provider: 'fixture',
    profileDisplayName: '合成模型 ws-a',
    now,
    request: {
      ...taskRequest('vid-foundation-recover'),
      expectedModel: { modelId, configVersion: 1 },
    },
  })
  return applyVideoSubmitFailure(
    created,
    { code: 'VIDEO_SERVICE_UNAVAILABLE', message: '合成服务暂不可用', status: 503 },
    now,
  )
}

export function orderRow(task: VideoTaskRecord) {
  return {
    taskId: 'bill-foundation-1',
    model: modelId,
    idempotencyKey: task.idempotencyKey,
    invocationId: task.invocation?.invocationId,
    invocationStatus: 'pending',
    state: 'pending',
    operation: 'video.generate',
    fee: unknownFee,
  }
}

export function bodyOf(route: Route): Record<string, unknown> {
  if (route.request().method() === 'GET' || route.request().postData() === null) return {}
  const raw: unknown = route.request().postDataJSON()
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {}
}

export function textOf(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback
}

export function json(route: Route, payload: unknown) {
  return route.fulfill({ json: payload })
}
