import { MP002_PATHS } from '../mp-002-contract.js'
import type { PlatformReadGrant } from '../platform-assets.client.js'
import { loopbackPlatform } from '../hypit-execution-policy.js'

export function matchesTransferGrant(grant: PlatformReadGrant, versionId: string, baseUrl: string) {
  if (grant.method !== 'GET' || grant.purpose !== 'transfer' || grant.versionId !== versionId) return false
  if (!/^[\w:-][\w.:-]{0,159}$/u.test(grant.grantId) || !URL.canParse(grant.url)) return false
  const expires = Date.parse(grant.expiresAt)
  if (!(expires > Date.now() && expires <= Date.now() + 300000)) return false
  return signedEndpoint(new URL(grant.url), MP002_PATHS.cosGrant(grant.grantId), baseUrl)
}

function signedEndpoint(url: URL, path: string, baseUrl: string) {
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) return false
  if (url.searchParams.size !== 1 || !url.searchParams.get('sig')?.trim()) return false
  return matchesPlatform(url, path, baseUrl)
}
function matchesPlatform(url: URL, path: string, baseUrl: string) {
  // 隔离夹具的 TLS 取件端口与本机中台不同。
  if (loopbackPlatform(baseUrl)) return loopbackPlatform(url.href) && url.pathname === path
  const base = new URL(baseUrl)
  if (base.protocol !== 'https:') return false
  return url.origin === base.origin && url.pathname === base.pathname.replace(/\/+$/u, '') + path
}
