import { mediaLimit, positive } from '../../../lib/hypit-media.ts'
import { asRecord, readJsonRecord } from '../../../lib/identity-client.ts'
import { readBoundedStream } from '../../../lib/proxy-body.ts'

import { assistantPath } from './assistant-api.ts'

function frame(value: unknown) {
  const row = asRecord(value)
  if (!row) throw Error()
  const { frameNumber, pts, firstPts, timeBaseNumerator: n, timeBaseDenominator: d } = row
  if (![frameNumber, pts, firstPts].every(Number.isSafeInteger) || !positive(n) || !positive(d)) throw Error()
  if (Number(frameNumber) < 0 || Number(pts) < Number(firstPts)) throw Error()
  return '#' + String(frameNumber) + ' · ' + (((Number(pts) - Number(firstPts)) * n) / d).toFixed(3) + ' 秒'
}
async function request(path: string, body: string, signal: AbortSignal) {
  const res = await fetch(path, {
    method: 'POST',
    body,
    signal,
    redirect: 'error',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
  })
  if (res.status === 200) return res
  await res.body?.cancel()
  throw Error(String(res.status))
}
export async function verify(res: Response, size: number, sha: unknown) {
  const binary = await readBoundedStream(res.body, size)
  if (!binary.ok || binary.bytes.length !== size) throw Error()
  const bytes = new Uint8Array(binary.bytes)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  if (Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('') !== sha) throw Error()
  return bytes
}
export async function loadFile(
  scope: { workspaceId: string; canvasId: string; grantId: string; profileKey: string },
  turnKey: string,
  page: number,
  video: boolean,
  abort: AbortSignal,
) {
  const root = assistantPath(scope.workspaceId, scope.canvasId, '/media/')
  const body = JSON.stringify({ turnKey, grantId: scope.grantId, profileKey: scope.profileKey, page })
  const signal = AbortSignal.any([abort, AbortSignal.timeout(65000)])
  const info = await readJsonRecord(await request(root + 'result', body, signal))
  const { size, sha, frames, type } = readMetadata(info, page, video)
  const res = await request(root + 'file', body, signal)
  if (res.headers.get('content-type') !== type) {
    await res.body?.cancel()
    throw Error()
  }
  const bytes = await verify(res, size, sha)
  return { frames, blob: new Blob([bytes], { type }) }
}
function readMetadata(info: Record<string, unknown> | undefined, page: number, video: boolean) {
  const file = asRecord(info?.file)
  const type = video ? 'video/mp4' : 'image/jpeg'
  if (info?.status !== 'ok' || file?.page !== page || file.contentType !== type) throw Error()
  if (!positive(file.byteSize, mediaLimit) || !validDimensions(file)) throw Error()
  return { size: file.byteSize, sha: file.sha256, type, frames: readFrames(info.frames, video) }
}
function readFrames(input: unknown, video: boolean) {
  if (!Array.isArray(input) || input.length > 100 || video !== (input.length === 0)) throw Error()
  return input.map(frame)
}
function validDimensions(file: Record<string, unknown>) {
  return (
    positive(file.width) &&
    positive(file.height) &&
    typeof file.sha256 === 'string' &&
    /^[a-f0-9]{64}$/u.test(file.sha256)
  )
}
