export const FRAME_JOBS_BASE_PATH = '/api/cy/frame-jobs/ws-1/workbenches/cy/projects/prj-1/frame-jobs'

export async function statusAndCode(response: Response): Promise<{ status: number; code?: string }> {
  const body = (await response.json()) as { code?: string }
  return { status: response.status, ...(body.code === undefined ? {} : { code: body.code }) }
}

export function sameOriginHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Origin: 'http://127.0.0.1',
    'Sec-Fetch-Site': 'same-origin',
    ...extra,
  }
}
