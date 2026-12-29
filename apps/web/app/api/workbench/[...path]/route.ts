import {
  proxyEditorDeliveryDownload,
  isEditorDeliveryDownloadPath,
} from '../../../../lib/editor-delivery-proxy.ts'
import {
  isProjectHistoryAccessPath,
  proxyProjectHistoryAccess,
} from '../../../../lib/project-history-proxy.ts'
import { isBookPageImagePath, proxyBookPageImage } from '../../../../lib/book-page-image-proxy.ts'
import { isBundleMediaPath, proxyBundleMedia } from '../../../../lib/bundle-media-proxy.ts'
import { proxyToBusinessApi } from '../../../../lib/identity-proxy.ts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (
    request.method === 'GET' &&
    !url.search &&
    request.headers.get('X-Admin-Usage-Page') === '20' &&
    /^\/api\/workbench\/workspaces\/[\w-]+\/workbenches\/(?:ic|cy|jm)\/usage\/summary$/u.test(url.pathname)
  ) {
    url.searchParams.set('pageSize', '20')
    return proxyToBusinessApi(
      new Request(url, { method: 'GET', headers: request.headers, signal: request.signal }),
      'workbench',
    )
  }
  if (isBookPageImagePath(url.pathname)) return proxyBookPageImage(request)
  if (isBundleMediaPath(url.pathname)) return proxyBundleMedia(request)
  if (isEditorDeliveryDownloadPath(url.pathname)) return proxyEditorDeliveryDownload(request)
  if (isProjectHistoryAccessPath(url.pathname)) return proxyProjectHistoryAccess(request)
  return proxyToBusinessApi(request, 'workbench')
}

export function POST(request: Request): Promise<Response> {
  return proxyToBusinessApi(request, 'workbench')
}

export function PUT(request: Request): Promise<Response> {
  return proxyToBusinessApi(request, 'workbench')
}

export function PATCH(request: Request): Promise<Response> {
  return proxyToBusinessApi(request, 'workbench')
}
