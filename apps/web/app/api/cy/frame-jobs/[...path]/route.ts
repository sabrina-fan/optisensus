import { proxyFrameJobsToBusinessApi } from '../../../../../lib/frame-jobs-proxy.ts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export function GET(request: Request): Promise<Response> {
  return proxyFrameJobsToBusinessApi(request)
}

export function POST(request: Request): Promise<Response> {
  return proxyFrameJobsToBusinessApi(request)
}
