import { proxyToBusinessApi } from '../../../../lib/identity-proxy.ts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export function GET(request: Request): Promise<Response> {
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
