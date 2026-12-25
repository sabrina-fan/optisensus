import { proxyDepthVideoToBusinessApi } from '../../../../lib/depth-video-proxy.ts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export function GET(request: Request): Promise<Response> {
  return proxyDepthVideoToBusinessApi(request)
}
