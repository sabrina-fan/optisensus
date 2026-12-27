import assert from 'node:assert/strict'
import { backdateHistoryExpiry } from '../../../../infrastructure/database/support/cy-008-test-db.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  approveStage,
  createEditFixture,
  createLayoutFlow,
  editOf,
  type EditApprovalTarget,
  type EditArtifactView,
} from './edit-approval-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './hypit-fixtures.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { referenceContext } from './reference-http-flow.mts'

type HistoryEntryView = {
  historyId: string
  versionNo: number
  title: string
  styleName: string
  category: string
  fileName: string
  outputSha256: string
  outputBytes: number
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
  sourceEditId: string
  sourceFlowVersion: number
  sourceApprovalId: string | null
  renderId: string
  outputVersionId: string
  deleted: boolean
  deletedAt: string | null
  expiresAt: string | null
  expired: boolean
  restorable: boolean
  purged: boolean
  purgedAt: string | null
  activeReferenceCount: number
  createdAt: string
  updatedAt: string
}

export type HistoryReferenceView = {
  referenceId: string
  historyId: string
  holderId: string
  state: 'active' | 'released'
  releasedAt: string | null
}

export type HistoryDetailView = HistoryEntryView & { references: HistoryReferenceView[] }

type HistoryListView = {
  retentionDays: number
  deleted: boolean
  query: string
  version: number | null
  total: number
  offset: number
  nextOffset: number | null
  entries: HistoryEntryView[]
}

export type HistoryAccessView = {
  grantId: string
  historyId: string
  versionNo: number
  purpose: 'preview' | 'download'
  url: string
  apiPath: string
  method: string
  expiresAt: string
  expiresInSeconds: number
  fileName: string
  outputSha256: string
  outputBytes: number
  revokedAt: string | null
}

export type FinalHistory = {
  fixture: Awaited<ReturnType<typeof createEditFixture>>
  editId: string
  final: EditArtifactView
  entry: HistoryEntryView
}

type HistoryRequestOptions = {
  method?: string
  body?: unknown
  cookie?: string | null
}

type HarnessState = {
  env?: ApiHttpTestEnvironment
  ctx?: PermissionContext
}

function createHarnessLifecycle(options: { batch: string; label: string; grantTtlSeconds?: string }) {
  const state: HarnessState = {}
  const before = async () => {
    state.env = await startApiHttpTestEnvironment({
      batch: options.batch,
      label: options.label,
      media: true,
      models: true,
      readGrantTtlSeconds: 600,
      extraEnv: {
        HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
        OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
        OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
        OPTISENSUS_HISTORY_ACCESS_GRANT_TTL_SECONDS: options.grantTtlSeconds ?? '2',
      },
    })
    state.ctx = referenceContext(state.env)
  }
  const after = async () => {
    await state.env?.stop()
  }
  const env = (): ApiHttpTestEnvironment => {
    if (!state.env) throw new Error('历史测试环境尚未启动')
    return state.env
  }
  const ctx = (): PermissionContext => {
    if (!state.ctx) throw new Error('历史测试上下文尚未就绪')
    return state.ctx
  }
  return { state, before, after, env, ctx }
}

function createHarnessRequests(lifecycle: ReturnType<typeof createHarnessLifecycle>) {
  const historyPath = (group: { workspaceId: string }, projectId: string, suffix = ''): string =>
    `/v1/workbench/workspaces/${group.workspaceId}/workbenches/cy/projects/${projectId}/history${suffix}`

  const request = (
    target: EditApprovalTarget,
    suffix = '',
    requestOptions: HistoryRequestOptions = {},
  ): Promise<ApiResponse> => {
    const cookie = requestOptions.cookie === undefined ? target.group.account.cookie : requestOptions.cookie
    return lifecycle.ctx().client.request(historyPath(target.group, target.project.id, suffix), {
      method: requestOptions.method ?? 'GET',
      ...(cookie === null ? {} : { cookie: cookie ?? undefined }),
      ...(requestOptions.body === undefined ? {} : { body: requestOptions.body }),
    })
  }

  const bodyOf = (response: ApiResponse, status = 200): Record<string, unknown> => {
    assert.equal(response.status, status, response.text)
    const body = response.body as Record<string, unknown>
    assert.equal(body.status, 'ok')
    return body
  }
  return {
    historyPath,
    request,
    bodyOf,
    listOf: (response: ApiResponse): HistoryListView => bodyOf(response).history as HistoryListView,
    detailOf: (response: ApiResponse): HistoryDetailView => bodyOf(response).history as HistoryDetailView,
    accessOf: (response: ApiResponse): HistoryAccessView => bodyOf(response, 201).access as HistoryAccessView,
  }
}

function createHarnessHistories(
  lifecycle: ReturnType<typeof createHarnessLifecycle>,
  requests: ReturnType<typeof createHarnessRequests>,
) {
  const createFinalHistory = async (label: string): Promise<FinalHistory> => {
    const ctx = lifecycle.ctx()
    const fixture = await createEditFixture(ctx, label)
    const edit = await createLayoutFlow(ctx, fixture.target, fixture.snapshot.snapshotId, fixture.proposalId)
    const locked = editOf(
      await approveStage(ctx, fixture.target, edit.editId, { stage: 'screenshots', version: 1, slot: 'B' }),
    )
    const approved = editOf(
      await approveStage(ctx, fixture.target, edit.editId, { stage: 'sample', version: 2 }),
    )
    assert.equal(approved.stage, 'final')
    assert.equal(locked.stage, 'sample')
    assert.ok(approved.final)
    const listed = requests.listOf(await requests.request(fixture.target))
    const entry = listed.entries.find((item) => item.renderId === approved.final?.renderId)
    assert.ok(entry, '成片确认后应自动归档到版本历史')
    return { fixture, editId: edit.editId, final: approved.final, entry }
  }

  const backdateExpiry = async (historyId: string): Promise<string> => {
    const boundary = new Date().toISOString()
    const projectUrl = lifecycle.env().space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!
    await backdateHistoryExpiry(projectUrl, historyId, boundary)
    return boundary
  }

  return { createFinalHistory, backdateExpiry }
}

export function createProjectHistoryHttpHarness(options: {
  batch: string
  label: string
  grantTtlSeconds?: string
}) {
  const lifecycle = createHarnessLifecycle(options)
  const requests = createHarnessRequests(lifecycle)
  const histories = createHarnessHistories(lifecycle, requests)
  return {
    before: lifecycle.before,
    async restart() {
      const env = lifecycle.env()
      await env.restart()
      lifecycle.state.ctx = referenceContext(env)
    },
    after: lifecycle.after,
    env: lifecycle.env,
    ctx: lifecycle.ctx,
    ...requests,
    ...histories,
  }
}
