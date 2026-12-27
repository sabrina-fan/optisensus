import { asRecord, readJsonRecord } from '../../../../../../lib/identity-client.ts'
import { sha256HexOf } from '../../../../../../lib/upload-stream.ts'
import { fetchVideoAssets, fetchVideoReadGrant } from '../../../../../../lib/video-generation-client.ts'
import type { HypitPopostScope } from '../../../../../../lib/hypit-popost-handoff.ts'

export type Transfer = HypitPopostScope & { login: string }

// 服务端页面与浏览器使用同一只读接口，避免历史导航复用已退出账号的页面参数。
export async function loginFingerprint(base = '', cookie?: string) {
  const response = await fetch(base + '/api/auth/get-session', {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: cookie ? { Cookie: cookie } : {},
  })
  const payload = response.ok ? await readJsonRecord(response) : undefined
  return fingerprint(payload)
}

function currentExpiry(value: unknown) {
  return typeof value === 'string' && Date.parse(value) > Date.now()
}

function validId(value: unknown) {
  return typeof value === 'string' && value.length > 0
}

function fingerprint(payload: Record<string, unknown> | undefined) {
  const session = asRecord(payload?.session)
  const user = asRecord(payload?.user)
  if (!session || !user || user.mustChangePassword || session.userId !== user.id) return ''
  if (!validId(session.id) || !validId(user.id)) return ''
  if (!currentExpiry(session.expiresAt)) return ''
  return sha256HexOf(new TextEncoder().encode(JSON.stringify([user.id, session.id])))
}

async function authorizedVideo({ workspaceId, projectId }: Transfer, version: string) {
  const assets = await fetchVideoAssets(workspaceId, projectId)
  const asset = assets.find(
    (item) => item.versionId === version && item.status === 'active' && item.contentType.startsWith('video/'),
  )
  if (!asset) return null
  const grant = await fetchVideoReadGrant(workspaceId, projectId, asset.id, version, 'preview')
  if (
    grant.versionId !== version ||
    grant.method !== 'GET' ||
    grant.purpose !== 'preview' ||
    !currentExpiry(grant.expiresAt)
  )
    return null
  return asset.name
}

export class TransferAccessError extends Error {}

export async function authorizeTransfer(scope: Transfer, version?: string) {
  try {
    const name = version ? await authorizedVideo(scope, version) : ''
    if (name !== null && scope.login && (await loginFingerprint()) === scope.login) return name
  } catch {
    // 授权请求的错误体可能含素材信息，不传给界面。
  }
  throw new TransferAccessError('无法确认当前登录或参考视频权限，请重新登录或检查授权后重新加载。')
}
