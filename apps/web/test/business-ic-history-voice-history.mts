import { expect } from '@playwright/test'
import type { HistoryKind, HistoryItem, HistoryOutput } from '../lib/generation-history-client.ts'
import { installGlobal, ok } from './business-ic-canvas-offline.mts'
import {
  historyAccount,
  historyActor,
  historyFile,
  historyProject,
  historyRow,
} from './business-ic-history-voice-fixtures.mts'

export type HistoryHttp = {
  calls: [string, string, unknown?][]
  reply: (path: string, init: RequestInit) => Response
}

type LoopState = { contentType: string }

export function createHistoryLoop(http: HistoryHttp, kind: HistoryKind) {
  const scope = { workspaceId: 'w 1', projectId: 'p+1', kind, accountId: 'alice' }
  const base = historyProject + '/generation-history'
  const list = base + '?kind=' + kind + '&view=normal&cursor=a%2B%2F%3D'
  const file = historyFile(kind, 'out')
  const row = historyRow(file)
  const url = 'https://media.invalid/file?sig=synthetic'
  const grant = historyProject + '/assets/a%2F1/versions/v%2B3/read-grants'
  const state: LoopState = { contentType: file.contentType }
  const fetches: RequestInit[] = []
  const reply = (path: string, init: RequestInit) => {
    if (path === historyAccount) return ok(historyActor)
    if (path === list) return ok({ items: [row], nextCursor: null, canManage: true })
    if (path === base + '/visibility') return ok({ excludedIds: [] })
    if (path === base) return ok({})
    if (path === grant)
      return Response.json(
        {
          status: 'ok',
          grant: {
            url,
            method: 'GET',
            purpose: 'transfer',
            versionId: file.versionId,
            expiresAt: '2099-01-01T00:00:00Z',
          },
        },
        { status: 201 },
      )
    if (path !== url) throw Error(path)
    fetches.push(init)
    return new Response(state.contentType === file.contentType ? 'bad' : 'html', {
      headers: { 'Content-Type': state.contentType },
    })
  }
  http.reply = reply
  return {
    scope,
    base,
    list,
    file,
    row,
    grant,
    fetches,
    setType(contentType: string) {
      state.contentType = contentType
    },
  }
}

type GuardMode = 'good' | 'bad-size' | 'bad-type' | 'revoked-after-media' | 'expired-after-media'
type GuardGrant = {
  method: string
  purpose: string
  assetId: string
  versionId: string
  url: string
  expiresAt: string
}
type GuardState = { grant: GuardGrant; mode: GuardMode; mediaReads: number; clock: number }

function transferGrant(file: HistoryOutput, expiresAt: number, url: string): GuardGrant {
  return {
    method: 'GET',
    purpose: 'transfer',
    assetId: file.assetId,
    versionId: file.versionId,
    url,
    expiresAt: new Date(expiresAt).toISOString(),
  }
}

function replyGuardBase(
  path: string,
  row: HistoryItem,
  state: GuardState,
  paths: { visibility: string; grant: string },
) {
  if (path === historyAccount) return ok(historyActor)
  if (path === paths.visibility) {
    const excluded = state.mode === 'revoked-after-media' && state.mediaReads > 0 ? [row.id] : []
    return ok({ excludedIds: excluded })
  }
  if (path === paths.grant) return Response.json({ status: 'ok', grant: state.grant }, { status: 201 })
  return undefined
}

function replyGuardMedia(
  path: string,
  file: HistoryOutput,
  bytes: Uint8Array<ArrayBuffer>,
  state: GuardState,
) {
  if (path !== 'https://media.invalid/history?sig=synthetic') throw Error(path)
  state.mediaReads++
  if (state.mode === 'expired-after-media') state.clock += 60_001
  if (state.mode === 'bad-size')
    return new Response(bytes.subarray(0, 3), { headers: { 'Content-Type': file.contentType } })
  if (state.mode === 'bad-type') return new Response(bytes, { headers: { 'Content-Type': 'text/plain' } })
  return new Response(bytes, { headers: { 'Content-Type': file.contentType } })
}

export function createHistoryGuard(http: HistoryHttp) {
  const scope = { workspaceId: 'w 1', projectId: 'p+1', kind: 'image' as const, accountId: 'alice' }
  const file = { ...historyFile('image'), fileName: 'out.png' }
  const row = historyRow(file)
  const base = historyProject + '/generation-history'
  const visibility = base + '/visibility'
  const grantPath = historyProject + '/assets/a%2F1/versions/v%2B3/read-grants'
  const media = 'https://media.invalid/history?sig=synthetic'
  const bytes = new TextEncoder().encode('good')
  const now = 1_900_000_000_000
  const future = now + 60_000
  const state: GuardState = {
    grant: transferGrant(file, future, media),
    mode: 'good',
    mediaReads: 0,
    clock: now,
  }
  const realNow = Date.now
  Date.now = () => state.clock
  const restoreLocation = installGlobal('location', new URL('https://app.invalid'))
  http.reply = (path) =>
    replyGuardBase(path, row, state, { visibility, grant: grantPath }) ??
    replyGuardMedia(path, file, bytes, state)
  return {
    scope,
    file,
    row,
    grantPath,
    calls: http.calls,
    invalidGrants: () => [
      { ...transferGrant(file, future, media), purpose: 'preview' },
      { ...transferGrant(file, future, media), method: 'POST' },
      { ...transferGrant(file, future, media), versionId: 'v+2' },
      { ...transferGrant(file, future, media), assetId: 'a/2' },
      transferGrant(file, now - 1, media),
      { ...transferGrant(file, future, media), url: 'https://user:pass@media.invalid/history' },
      { ...transferGrant(file, future, media), url: 'http://media.invalid/history' },
    ],
    prepareGrant(grant: GuardGrant) {
      state.grant = grant
      state.mode = 'good'
      state.mediaReads = 0
      http.calls.length = 0
    },
    prepareMode(mode: GuardMode, resetClock = false) {
      state.grant = transferGrant(file, future, media)
      state.mode = mode
      state.mediaReads = 0
      http.calls.length = 0
      if (resetClock) state.clock = now
    },
    get mediaReads() {
      return state.mediaReads
    },
    restore() {
      Date.now = realNow
      restoreLocation()
    },
  }
}

export function expectInvalidGrantRejected(
  calls: HistoryHttp['calls'],
  mediaReads: number,
  grantPath: string,
) {
  expect(mediaReads).toBe(0)
  expect(calls.filter(([method, path]) => method === 'POST' && path.endsWith('/visibility'))).toHaveLength(1)
  expect(calls.find(([method, path]) => method === 'POST' && path === grantPath)).toEqual([
    'POST',
    grantPath,
    { purpose: 'transfer' },
  ])
}

export function expectBadMediaRejected(calls: HistoryHttp['calls'], mediaReads: number) {
  expect(mediaReads).toBe(1)
  expect(calls.filter(([method, path]) => method === 'GET' && path === historyAccount)).toHaveLength(1)
  expect(calls.filter(([method, path]) => method === 'POST' && path.endsWith('/visibility'))).toHaveLength(1)
}

export function expectAfterMediaRejected(
  calls: HistoryHttp['calls'],
  mediaReads: number,
  status?: number,
  error?: unknown,
) {
  expect(mediaReads).toBe(1)
  expect(calls.filter(([method, path]) => method === 'POST' && path.endsWith('/visibility'))).toHaveLength(2)
  if (status !== undefined) expect(error).toMatchObject({ status })
}
