import { proxyLibraryToBusinessApi } from '../../../../../lib/library-proxy.ts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export function GET(request: Request): Promise<Response> {
  return proxyLibraryToBusinessApi(request)
}

export function POST(request: Request): Promise<Response> {
  return proxyLibraryToBusinessApi(request)
}

export function DELETE(request: Request): Promise<Response> {
  return proxyLibraryToBusinessApi(request)
}
