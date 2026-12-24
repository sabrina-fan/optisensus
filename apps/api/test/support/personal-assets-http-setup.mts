import { createHash } from 'node:crypto'
import type { ApiResponse } from './identity-http-client.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createApiClient } from './identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'
import {
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  permissionChangedPassword,
  type ActiveAccount,
} from './permissions-http-flow.mts'
import { buildZip } from './imports-zip-builder.mts'

export type PersonalAssetsHarness = {
  env: ApiHttpTestEnvironment
  ctx: FlowContext
  stop(): Promise<void>
}

export type IcWorkspace = {
  account: ActiveAccount
  workspaceId: string
  namespace: string
}

export type PersonalAssetFileView = {
  assetVersionId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  width: number | null
  height: number | null
  durationMs: number | null
}

export type PersonalAssetReferenceView = {
  id: string
  entryId: string
  target: string
  state: string
  assetVersionId: string | null
}

export type PersonalAssetEntryView = {
  id: string
  kind: 'text' | 'image' | 'video' | 'audio'
  title: string
  content: string | null
  assetVersionId: string | null
  file: PersonalAssetFileView | null
  tags: string[]
  category: string | null
  source: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
  updatedAt: string
  references: PersonalAssetReferenceView[]
}

export type PersonalAssetReceipt = {
  receiptId: string | null
  revision: number
  digest: string
  entryCount: number
  savedAt: string | null
}

export type PersonalAssetListBody = {
  status: string
  entries: PersonalAssetEntryView[]
  receipt: PersonalAssetReceipt
  count: number
  total: number
}

export type PersonalAssetMutationBody = {
  status: string
  entry?: PersonalAssetEntryView
  entries?: PersonalAssetEntryView[]
  receipt?: PersonalAssetReceipt
  imported?: { count: number; entryIds: string[]; fileCount: number }
  deleted?: { entryId: string; removed: boolean }
  outbox?: { drained: number; pending: number }
  edited?: string[]
  removed?: string[]
  missing?: Record<string, boolean>
}

export function sha256Hex(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function personalPath(workspaceId: string, suffix = '', workbench = 'ic'): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/personal-assets${suffix}`
}

function contextFor(env: ApiHttpTestEnvironment): FlowContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

export async function startPersonalAssetsHarness(): Promise<PersonalAssetsHarness> {
  const env = await startApiHttpTestEnvironment({
    batch: 'personalassets',
    label: '个人素材库 API',
    partSizeBytes: 4096,
    readGrantTtlSeconds: 2,
  })
  return { env, ctx: contextFor(env), stop: () => env.stop() }
}

export async function createIcWorkspace(ctx: FlowContext, label: string): Promise<IcWorkspace> {
  const account = await createActiveAccount(ctx, `ic011-${label}@example.test`, `IC011 ${label}`)
  const workspaceId = await createWorkspace(ctx, `IC-011 ${label} 空间`, account.email)
  const namespace = await grantEntitlement(ctx, account.cookie, workspaceId, 'ic')
  return { account, workspaceId, namespace }
}

export async function signInAgain(ctx: FlowContext, email: string): Promise<string> {
  const response = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password: permissionChangedPassword },
  })
  if (response.status !== 200) throw new Error(`relogin failed: ${response.text}`)
  return ctx.client.sessionFrom(response).cookie
}

export type PackageFixture = {
  archive: Buffer
  videoBytes: Buffer
  pngBytes: Buffer
  videoSha: string
  pngSha: string
}

export function syntheticPng(seed = 7, length = 96): Buffer {
  const bytes = Buffer.alloc(length, seed)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0)
  bytes.writeUInt32BE(seed, 8)
  return bytes
}

const PACKAGE_TIME = '2026-12-01T00:00:00.000Z'

function sharedVideoAsset(id: string, title: string, videoBytes: Buffer): Record<string, unknown> {
  return {
    id,
    kind: 'video',
    title,
    coverUrl: '',
    tags: ['公园', '视频'],
    category: '视频',
    source: '合成包',
    createdAt: PACKAGE_TIME,
    updatedAt: PACKAGE_TIME,
    data: {
      url: '',
      storageKey: 'server:shared-video',
      fileName: 'shared.webm',
      bytes: videoBytes.length,
      mimeType: 'video/webm',
      width: 320,
      height: 180,
      durationMs: 2000,
    },
  }
}

function sharedVideoManifest(pngBytes: Buffer, videoBytes: Buffer): Record<string, unknown> {
  return {
    app: 'infinite-canvas',
    version: 1,
    exportedAt: PACKAGE_TIME,
    assets: [
      {
        id: 'client-text',
        kind: 'text',
        title: '湖畔提示词',
        coverUrl: '',
        tags: ['公园', '湖边'],
        category: '提示词',
        source: '合成包',
        createdAt: PACKAGE_TIME,
        updatedAt: PACKAGE_TIME,
        data: { content: '雾气中的湖边栈道，清晨柔光' },
      },
      {
        id: 'client-image',
        kind: 'image',
        title: '湖畔参考图',
        coverUrl: '',
        tags: ['公园'],
        category: '参考图',
        createdAt: PACKAGE_TIME,
        updatedAt: PACKAGE_TIME,
        data: {
          dataUrl: '',
          storageKey: 'image:cover',
          fileName: 'cover.png',
          bytes: pngBytes.length,
          mimeType: 'image/png',
          width: 200,
          height: 120,
        },
      },
      sharedVideoAsset('shared-video-a', '共享视频甲', videoBytes),
      sharedVideoAsset('shared-video-b', '共享视频乙', videoBytes),
    ],
    files: [
      { storageKey: 'image:cover', path: 'files/cover.png', mimeType: 'image/png', bytes: pngBytes.length },
      {
        storageKey: 'server:shared-video',
        path: 'files/shared.webm',
        mimeType: 'video/webm',
        bytes: videoBytes.length,
      },
    ],
  }
}

export function sharedVideoPackage(): PackageFixture {
  const videoBytes = Buffer.alloc(5000, 0x56)
  Buffer.from('synthetic-webm-shared-video-').copy(videoBytes, 0)
  const pngBytes = syntheticPng()
  const manifest = sharedVideoManifest(pngBytes, videoBytes)
  const archive = buildZip([
    { name: 'assets.json', data: JSON.stringify(manifest) },
    { name: 'files/cover.png', data: pngBytes },
    { name: 'files/shared.webm', data: videoBytes },
  ])
  return {
    archive,
    videoBytes,
    pngBytes,
    videoSha: sha256Hex(videoBytes),
    pngSha: sha256Hex(pngBytes),
  }
}

export async function requestPersonal(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  suffix: string,
  options: { body?: unknown; method?: string; workbench?: string } = {},
): Promise<ApiResponse> {
  return ctx.client.request(personalPath(workspaceId, suffix, options.workbench), {
    method: options.method ?? 'POST',
    cookie,
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

export async function listPersonal(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  query = '',
  workbench = 'ic',
): Promise<PersonalAssetListBody> {
  const response = await requestPersonal(ctx, cookie, workspaceId, query, {
    method: 'GET',
    workbench,
  })
  if (response.status !== 200) throw new Error(`list failed ${response.status}: ${response.text}`)
  return response.body as PersonalAssetListBody
}

export async function importZip(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  archive: Buffer,
  extra: Record<string, unknown> = {},
): Promise<ApiResponse> {
  return requestPersonal(ctx, cookie, workspaceId, '/import', {
    body: {
      fileName: '我的素材.zip',
      contentBase64: archive.toString('base64'),
      ...extra,
    },
  })
}

export async function exportZip(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  body: unknown = {},
): Promise<ApiResponse> {
  return requestPersonal(ctx, cookie, workspaceId, '/export', { body })
}

export async function fetchReadGrant(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  entryId: string,
  purpose: 'preview' | 'transfer' = 'transfer',
): Promise<{ status: number; bytes: Buffer }> {
  const response = await requestPersonal(ctx, cookie, workspaceId, `/entries/${entryId}/read-grants`, {
    body: { purpose },
  })
  if (response.status !== 201) return { status: response.status, bytes: Buffer.alloc(0) }
  const grant = (response.body as { grant: { url: string; method: string } }).grant
  const fetched = await fetch(grant.url, { method: grant.method })
  return { status: fetched.status, bytes: Buffer.from(await fetched.arrayBuffer()) }
}
