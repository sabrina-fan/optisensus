import type { IncomingMessage, ServerResponse } from 'node:http'
import { handleRenewGrant } from './assets-platform-stub-grants.mts'
import { handleAssetVersion } from './assets-platform-stub-assets.mts'
import { handleCleanupRun } from './assets-platform-stub-cleanup.mts'
import { handleCosGrant } from './assets-platform-stub-cos.mts'
import { sendError } from './assets-platform-stub-http.mts'
import type { StubState } from './assets-platform-stub-types.mts'
import { handleUploadItem, handleUploadsCollection } from './assets-platform-stub-uploads.mts'
import { handleWriteGrantsCollection, handleWriteItem } from './assets-platform-stub-writes.mts'

export async function dispatchStubRequest(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  const method = request.method ?? 'GET'
  if (url.pathname.startsWith('/v1/cos/grants/')) {
    await handleCosGrant(state, { request, response, url, pathname: url.pathname, method })
    return
  }
  if (url.pathname === '/v1/storage/cleanup/run') {
    await handleCleanupRun(state, request, response, method)
    return
  }
  if (url.pathname === '/v1/storage/uploads') {
    await handleUploadsCollection(state, request, response, method)
    return
  }
  if (url.pathname === '/v1/storage/write-grants') {
    await handleWriteGrantsCollection(state, request, response, method)
    return
  }
  return dispatchItem(state, request, response, url.pathname, method)
}

async function dispatchItem(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  method: string,
) {
  const renewal = /^\/v1\/storage\/grants\/([^/]+)\/renew$/u.exec(pathname)
  if (renewal) return handleRenewGrant(state, request, response, renewal[1]!)
  if (await handleUploadItem(state, request, response, pathname, method)) return
  if (await handleWriteItem(state, request, response, pathname, method)) return
  if (await handleAssetVersion(state, request, response, pathname, method)) return
  sendError(response, 404, 'NOT_FOUND', '接口不存在')
}
