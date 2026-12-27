import { MP002_PATHS } from './mp-002-contract.ts'
import type { PlatformReadGrant } from './platform-assets.client.ts'

export function matchesPreviewGrant(grant: PlatformReadGrant, versionId: string, baseUrl: string) {
  if (
    !grant.grantId ||
    grant.versionId !== versionId ||
    grant.method !== 'GET' ||
    grant.purpose !== 'preview'
  )
    return false
  return isPreviewEndpoint(grant, baseUrl)
}

function isPreviewEndpoint(grant: PlatformReadGrant, baseUrl: string) {
  if (!URL.canParse(grant.url)) return false
  const url = new URL(grant.url)
  if (url.username || url.password || url.hash) return false
  const base = new URL(baseUrl)
  if (url.origin === base.origin)
    return url.pathname === base.pathname.replace(/\/+$/u, '') + MP002_PATHS.cosGrant(grant.grantId)
  return (
    url.protocol === 'https:' &&
    !url.port &&
    /^[a-z0-9-]+-\d+\.cos\.[a-z0-9-]+\.myqcloud\.com$/u.test(url.hostname)
  )
}
