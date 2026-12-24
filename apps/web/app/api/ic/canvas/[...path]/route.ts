import { proxyCanvasArchiveToBusinessApi } from '../../../../../lib/canvas-archive-proxy.ts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export function GET(request: Request): Promise<Response> {
  return proxyCanvasArchiveToBusinessApi(request)
}

export function POST(request: Request): Promise<Response> {
  return proxyCanvasArchiveToBusinessApi(request)
}

export function PATCH(request: Request): Promise<Response> {
  return proxyCanvasArchiveToBusinessApi(request)
}

export function PUT(request: Request): Promise<Response> {
  return proxyCanvasArchiveToBusinessApi(request)
}

export function DELETE(request: Request): Promise<Response> {
  return proxyCanvasArchiveToBusinessApi(request)
}
