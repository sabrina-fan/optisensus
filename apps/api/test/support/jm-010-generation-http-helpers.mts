import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { jmSend, jmTaskPath } from './jm-http-flow.mts'
import type {
  GenerationAttemptView,
  GenerationBase,
  GenerationResponse,
  GenerationView,
} from './jm-010-generation-types.mts'

export function generationPath(base: GenerationBase, suffix = ''): string {
  return `${jmTaskPath(base.group, base.project.id)}/${base.task.id}/generation${suffix}`
}

export async function getGeneration(base: GenerationBase): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', generationPath(base))
}

export async function submitGeneration(base: GenerationBase, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', generationPath(base, '/submit'), body)
}

export async function replaceGeneration(base: GenerationBase, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', generationPath(base, '/replace'), body)
}

export async function refreshGeneration(base: GenerationBase, body: unknown = {}): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', generationPath(base, '/refresh'), body)
}

export async function stopGeneration(base: GenerationBase, body: unknown = {}): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', generationPath(base, '/stop'), body)
}

export function generationOf(response: ApiResponse, expectedStatus = 200): GenerationView {
  assert.equal(response.status, expectedStatus, `生成响应异常: ${response.text}`)
  assertNoGenerationLeak(response)
  const body = response.body as GenerationResponse
  assert.equal(body.status, 'ok')
  assert.ok(body.generation)
  return body.generation
}

export function generationResponseOf(response: ApiResponse, expectedStatus = 200): GenerationResponse {
  assert.equal(response.status, expectedStatus, `生成响应异常: ${response.text}`)
  assertNoGenerationLeak(response)
  const body = response.body as GenerationResponse
  assert.equal(body.status, 'ok')
  assert.ok(body.generation)
  return body
}

export function attemptOfAttempt(response: ApiResponse, expectedStatus = 200): GenerationAttemptView {
  const body = generationResponseOf(response, expectedStatus)
  assert.ok(body.attempt, '响应缺少 attempt')
  return body.attempt
}

export function attemptFor(generation: GenerationView, attemptId: string): GenerationAttemptView {
  const found = generation.attempts.find((attempt) => attempt.attemptId === attemptId)
  assert.ok(found, `未找到生成记录 ${attemptId}`)
  return found
}

export function latestAttempt(generation: GenerationView, segmentIndex?: number): GenerationAttemptView {
  const attempts = generation.attempts.filter(
    (attempt) => segmentIndex === undefined || attempt.segmentIndex === segmentIndex,
  )
  const latest = attempts.at(-1)
  assert.ok(latest, '尚未生成记录')
  return latest
}

export function assertNoGenerationLeak(response: ApiResponse): void {
  for (const forbidden of [
    'credentialAlias',
    'vendor-seedance',
    'ownerNamespace',
    'objectKey',
    'storageKey',
    'signingSecret',
  ]) {
    assert.ok(!response.text.includes(forbidden), `生成响应不得泄露 ${forbidden}`)
  }
}
