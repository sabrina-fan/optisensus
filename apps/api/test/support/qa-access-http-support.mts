import assert from 'node:assert/strict'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import type { StudioScenario, StudioWorkbench, UploadedVideo } from './frame-studio-http-harness.mts'
import { harness } from './frame-studio-http-helpers.mts'
import { workbenchForbiddenBody } from './permissions-http-flow.mts'

export type ActorKey = 'ic' | 'cy' | 'jm' | 'multi'
export type Method = 'GET' | 'POST' | 'DELETE'

export const SAME_PROJECT = '同名项目'
export const SAME_ASSET = '同名素材'
export const SAME_INTENT = 'qa-same-intent'

export type ScopeEntry = {
  owner: ActorKey
  workbench: StudioWorkbench
  sc: StudioScenario
  jobId: string
  job: Record<string, unknown>
  uploaded: UploadedVideo
}

export function request(cookie: string, method: Method, path: string, body?: unknown): Promise<ApiResponse> {
  return createApiClient(harness().base).request(path, {
    method,
    cookie,
    ...(body === undefined ? {} : { body }),
  })
}

export function projectsPath(sc: StudioScenario): string {
  return harness()
    .jobPath(sc)
    .replace(/\/projects\/[^/]+\/frame-jobs$/u, '/projects')
}

export function projectDetailPath(sc: StudioScenario): string {
  return `${projectsPath(sc)}/${sc.project.id}`
}

export function jobBase(sc: StudioScenario, jobId: string): string {
  return `${harness().jobPath(sc)}/${jobId}`
}

export async function streamStatus(cookie: string, path: string): Promise<number> {
  const response = await fetch(`${harness().base}${path}`, {
    headers:
      cookie.length === 0 ? { Accept: 'text/event-stream' } : { Cookie: cookie, Accept: 'text/event-stream' },
    signal: AbortSignal.timeout(2000),
  })
  await response.arrayBuffer()
  return response.status
}

export function forbiddenSecrets(entry: ScopeEntry): string[] {
  return [
    entry.sc.group.workspaceId,
    entry.sc.project.id,
    entry.sc.group.namespace,
    entry.sc.group.account.userId,
    entry.uploaded.assetId,
    entry.uploaded.version.versionId,
    entry.jobId,
  ]
}

export function assertNoForbiddenLeak(
  label: string,
  response: ApiResponse,
  secrets: readonly string[],
): void {
  for (const secret of secrets) {
    assert.equal(response.text.includes(secret), false, `${label} 不得泄露 ${secret}`)
  }
}

export function assertWorkbenchForbidden(
  label: string,
  response: ApiResponse,
  secrets: readonly string[],
): void {
  assert.equal(response.status, 403, `${label}: ${response.text}`)
  assert.deepEqual(response.body, workbenchForbiddenBody)
  assertNoForbiddenLeak(label, response, secrets)
}
