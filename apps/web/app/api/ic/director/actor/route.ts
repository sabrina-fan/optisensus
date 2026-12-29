import { canRenderActor, validDirectorId } from '../../../../../lib/ic-director-access.ts'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../lib/api-base.ts'

import { asRecord } from '../../../../../lib/identity-client.ts'
import { sameOriginRequest } from '../../../../../lib/identity-proxy.ts'
import { UE_BUNDLE_MODEL, ueBundleModelOf } from '../../../../../lib/ue-bundle-model.ts'

export const runtime = 'nodejs'
const headers = {
  'Cache-Control': 'private, no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src-attr 'unsafe-inline'; sandbox",
  'Referrer-Policy': 'no-referrer',
  'Content-Type': 'application/octet-stream',
}
const reject = (status: number) => new Response(null, { status, headers })

async function discard(response: Response) {
  await response.body?.cancel().catch(() => undefined)
}

async function timedFetch(url: string, init: RequestInit, timeout: number) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

type Rejected = { kind: 'reject'; response: Response }
type ModelSelection = Rejected | { kind: 'missing' } | { kind: 'ready'; id: string }
const bundleId = /^bnd_[a-f0-9-]{36}$/u

function rejectOutcome(status: number): Rejected {
  return { kind: 'reject', response: reject(status) }
}

function upstreamStatus(response: Response) {
  return [401, 403, 404, 416, 422].includes(response.status) ? response.status : 503
}

async function rejectUpstream(response: Response): Promise<Rejected> {
  await discard(response)
  return rejectOutcome(upstreamStatus(response))
}

async function bundleFetch(url: string, cookie: string, timeout: number) {
  try {
    return await timedFetch(
      url,
      {
        headers: { Cookie: cookie, 'Accept-Encoding': 'identity' },
        cache: 'no-store',
        redirect: 'error',
      },
      timeout,
    )
  } catch {
    return undefined
  }
}

async function responseJson(response: Response): Promise<unknown> {
  return await response.json().catch(() => undefined)
}

function isModelSummary(value: unknown) {
  const row = asRecord(value)
  return (
    row?.source === 'ic' &&
    row.kind === 'ic-model' &&
    row.visibility === 'shared' &&
    row.key === UE_BUNDLE_MODEL.key
  )
}

function selectSharedModel(value: unknown): ModelSelection {
  const listing = asRecord(value)
  if (!listing || !Array.isArray(listing.items)) return { kind: 'reject', response: reject(422) }
  const matches = listing.items.filter(isModelSummary)
  if (matches.length === 0) return { kind: 'missing' }
  if (matches.length !== 1) return rejectOutcome(422)
  const id = asRecord(matches[0])?.id
  if (typeof id !== 'string' || !bundleId.test(id)) return rejectOutcome(422)
  return { kind: 'ready', id }
}

async function findSharedModel(root: string, cookie: string): Promise<ModelSelection> {
  const list = await bundleFetch(root, cookie, 8000)
  if (!list) return rejectOutcome(503)
  if (list.status === 401 || list.status === 403) {
    await discard(list)
    return rejectOutcome(list.status)
  }
  // A deployment without the bundle service can keep using its controlled file fallback.
  if (list.status === 503) {
    await discard(list)
    return { kind: 'missing' }
  }
  if (!list.ok) return await rejectUpstream(list)
  return selectSharedModel(await responseJson(list))
}

function invalidSharedMedia(response: Response, model: typeof UE_BUNDLE_MODEL) {
  const type = response.headers.get('content-type')?.split(';', 1)[0]
  const length = Number(response.headers.get('content-length'))
  const encoding = response.headers.get('content-encoding')?.toLowerCase()
  return (
    type !== model.mimeType ||
    length !== model.bytes ||
    !response.body ||
    Boolean(encoding && encoding !== 'identity')
  )
}

async function loadSharedModel(root: string, id: string, cookie: string) {
  const itemPath = root + '/' + encodeURIComponent(id)
  const detail = await bundleFetch(itemPath, cookie, 8000)
  if (!detail) return reject(503)
  if (!detail.ok) return (await rejectUpstream(detail)).response
  const model = ueBundleModelOf(asRecord(await responseJson(detail))?.item)
  if (!model) return reject(422)
  const media = await bundleFetch(itemPath + '/media/model', cookie, 12000)
  if (!media) return reject(503)
  if (!media.ok) return (await rejectUpstream(media)).response
  if (invalidSharedMedia(media, model)) {
    await discard(media)
    return reject(422)
  }
  return new Response(media.body, {
    status: 200,
    headers: { ...headers, 'Content-Length': String(model.bytes) },
  })
}

async function sharedLicensedModel(cookie: string, workspace: string) {
  const base = resolveBusinessApiBase()
  if (!base) return reject(503)
  const root = base + '/v1/workbench/workspaces/' + encodeURIComponent(workspace) + '/workbenches/ic/bundles'
  const selected = await findSharedModel(root, cookie)
  if (selected.kind === 'missing') return undefined
  if (selected.kind === 'reject') return selected.response
  return await loadSharedModel(root, selected.id, cookie)
}

async function privateLicensedModel() {
  const path = process.env.OPTISENSUS_DIRECTOR_UE_GLB
  if (!path || !isAbsolute(path)) return reject(503)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size !== UE_BUNDLE_MODEL.bytes) return reject(422)
    const data = new Uint8Array(UE_BUNDLE_MODEL.bytes)
    const result = await file.read(data, 0, data.length, 0)
    if (
      result.bytesRead !== data.length ||
      createHash('sha256').update(data).digest('hex') !== UE_BUNDLE_MODEL.sha256
    )
      return reject(422)
    return new Response(data, {
      headers: { ...headers, 'Content-Length': String(UE_BUNDLE_MODEL.bytes) },
    })
  } finally {
    await file.close()
  }
}

function validRenderRequest(request: Request) {
  return sameOriginRequest(request) && request.headers.get('x-director-render') === 'ue-v1'
}

function directorTarget(request: Request) {
  const params = new URL(request.url).searchParams
  const workspace = params.get('workspaceId') ?? ''
  const canvas = params.get('canvasId') ?? ''
  return validDirectorId(workspace) && validDirectorId(canvas) ? { workspace, canvas } : undefined
}

export async function POST(request: Request) {
  if (!validRenderRequest(request)) return reject(403)
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return reject(401)
  const target = directorTarget(request)
  if (!target) return reject(400)
  try {
    if (!(await canRenderActor(cookie, target.workspace, target.canvas))) return reject(403)
    return (await sharedLicensedModel(cookie, target.workspace)) ?? (await privateLicensedModel())
  } catch {
    return reject(503)
  }
}
