import { currentExpiry, loginFingerprint } from './handoff-session.ts'
import { fetchVideoAssets, fetchVideoReadGrant } from '../../../../../../lib/video-generation-client.ts'
import type { HypitPopostScope } from '../../../../../../lib/hypit-popost-handoff.ts'

export type Transfer = HypitPopostScope & { login: string }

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
