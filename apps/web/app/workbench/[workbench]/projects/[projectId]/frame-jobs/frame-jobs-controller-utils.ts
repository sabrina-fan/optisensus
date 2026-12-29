import type { FrameClientError } from '../../../../../../lib/frame-jobs-client.ts'
import type { FrameJobView } from '../../../../../../lib/frame-jobs-types.ts'

function storageKey(projectId: string): string {
  return `optisensus.frame-job.last:${projectId}`
}

export function readLastJobId(projectId: string): string {
  try {
    return window.sessionStorage.getItem(storageKey(projectId)) ?? ''
  } catch {
    return ''
  }
}

export function writeLastJobId(projectId: string, jobId: string): void {
  try {
    window.sessionStorage.setItem(storageKey(projectId), jobId)
  } catch {
    // 存储不可用时仍可通过 URL 的 jobId 恢复。
  }
}

export function replaceJobQuery(jobId: string): void {
  try {
    const url = new URL(window.location.href)
    url.searchParams.set('jobId', jobId)
    window.history.replaceState({}, '', url)
  } catch {
    // 地址栏不可写不影响当前任务展示。
  }
}

export function localError(message: string, code?: string): FrameClientError {
  return { status: 0, message, network: false, ...(code === undefined ? {} : { code }) }
}

export function upsertHistory(list: readonly FrameJobView[], job: FrameJobView): FrameJobView[] {
  const rest = list.filter((entry) => entry.jobId !== job.jobId)
  return [job, ...rest].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).slice(0, 20)
}

export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal?.addEventListener('abort', finish, { once: true })
  })
}

export function isJobStale(jobId: string, job: FrameJobView | null): boolean {
  return job === null || job.jobId !== jobId
}
