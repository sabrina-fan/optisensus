import {
  proxyEditorDeliveryDownload,
  isEditorDeliveryDownloadPath,
} from '../../../../lib/editor-delivery-proxy.ts'
import {
  isProjectHistoryAccessPath,
  proxyProjectHistoryAccess,
} from '../../../../lib/project-history-proxy.ts'
import { proxyToBusinessApi } from '../../../../lib/identity-proxy.ts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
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
